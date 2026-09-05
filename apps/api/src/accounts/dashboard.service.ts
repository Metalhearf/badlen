import { Injectable } from '@nestjs/common';
import {
  computeWindowChange,
  windowStart,
  ACCOUNT_CATEGORY,
  categoryRecordsDatedFlows,
  type PeriodFlow,
  type TimeWindow,
} from '@badlen/shared';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';
import { freshnessOf, ValuationService } from './valuation.service';
import { isIncomplete, seriesGapOf, seriesAssumptionOf } from './snapshot-pricing';
import { assetsByCat, categoriesHoldingAssets, sumOfCategories } from './snapshot-breakdown';
import { LOT_ORDER } from '../common/lot-quantity';

/** Builds the dashboard payload: valuation plus the net-worth series for the selected window/category. */
@Injectable()
export class DashboardService {
  constructor(
    private readonly valuation: ValuationService,
    private readonly prisma: PrismaService,
  ) {}

  async build(userId: string, window: TimeWindow, categories: string[] | null) {
    const valuation = await this.valuation.computeForUser(userId);

    const snapshots = await this.prisma.netWorthSnapshot.findMany({
      where: { userId },
      orderBy: { date: 'asc' },
      select: { date: true, net: true, gross: true, breakdown: true },
    });
    // Series value = the whole net worth and the whole gross (two distinct stored
    // columns: the header's net/gross toggle switches between these two curves), or
    // what the selected categories were worth together, read off the same stored
    // breakdown the decomposition below is drawn from. One category is that sum over a
    // set of one, which is what keeps the reader who ticks a single box on exactly the
    // curve the old single-choice filter drew.
    const series = snapshots.map((s) => {
      const date = s.date.toISOString().slice(0, 10);
      // Whether the sources answered for every line the day this point was taken.
      // The curve draws such a point differently, because a figure understated by a
      // source that was down is otherwise indistinguishable from a real fall.
      const incomplete = isIncomplete(s.breakdown);
      if (categories) {
        // Gross and net part company on a set holding a debt -- `passif`, or an
        // overdrawn current account -- and that is the one place this pair says
        // something the old code could not: it wrote the signed sum into both columns,
        // so a negative category read as a negative *gross* while the headline beside
        // it reported a gross of zero and the debt under liabilities.
        const { gross, net } = sumOfCategories(s.breakdown, categories);
        return { date, net: net.toFixed(2), gross: gross.toFixed(2), incomplete };
      }
      return { date, net: s.net.toString(), gross: s.gross.toString(), incomplete };
    });

    // What the reader themselves paid into the accounts on screen, dated, so the
    // variation below can be what the market did and nothing else.
    const flows = await this.contributions(userId, categories);

    // One change per curve, so the pill matches the curve the header is showing.
    const now = new Date();
    const changeOver = (pick: (p: (typeof series)[number]) => string) =>
      computeWindowChange(
        series.map((s) => ({ date: s.date, value: pick(s) })),
        window,
        now,
        flows,
      );
    const change = changeOver((s) => s.net);
    const changeGross = changeOver((s) => s.gross);

    const start = windowStart(new Date(), window);
    const startStr = start ? start.toISOString().slice(0, 10) : null;
    const visibleSeries = startStr ? series.filter((s) => s.date >= startStr) : series;

    // What the drawn curve rests on, read back from the freshness each point
    // recorded on the day it was taken. Scoped to the visible window, like the
    // headline freshness just below: a dip left by a source that was down two
    // years ago says nothing about the month on screen.
    const visibleDates = new Set(visibleSeries.map((s) => s.date));
    const visiblePoints = snapshots
      .map((s) => ({ date: s.date.toISOString().slice(0, 10), breakdown: s.breakdown }))
      .filter((s) => visibleDates.has(s.date));
    const seriesGap = seriesGapOf(visiblePoints);
    // The other thing the drawn curve does not say by itself: how much of it was
    // never held. A reconstructed point values a line with no dated lot at today's
    // quantity, so the left end of the curve, and the change pill measured from it,
    // can describe a portfolio the reader did not own yet.
    const seriesAssumption = seriesAssumptionOf(visiblePoints);

    // What each drawn point is made of, so the one curve can be read either as a
    // line or as the stack of asset categories that adds up to it. The same reading
    // of the same stored points the allocation drift of /evolution divides into
    // shares (`assetsByCat`), left in euros here because a stack whose bands are
    // amounts is the figure above it taken apart, and one turned into percentages
    // would be a second chart that no longer answers "how much".
    //
    // Only the drawn points carry it: a whole history is thousands of points, and
    // eight figures on each of the ones outside the window is payload spent on a
    // chart that will never draw them.
    //
    // And only over what the filter is actually showing. The bands are the selected
    // categories that carry an asset, so a reader who ticked Livrets and Crypto gets
    // their curve split in two the way the whole wealth is split in eight. Under one
    // category the series already is that category, so its stack would be a single band
    // the width of the curve: fewer than two bands is returned as null, which is what
    // tells the header not to offer a decomposition that decomposes nothing.
    const holding = categoriesHoldingAssets(visiblePoints.map((p) => p.breakdown)).filter(
      (key) => !categories || categories.includes(key),
    );
    const stackCategories = holding.length < 2 ? null : holding;
    const breakdownByDate = new Map(visiblePoints.map((p) => [p.date, p.breakdown]));
    const drawnSeries =
      stackCategories === null
        ? visibleSeries
        : visibleSeries.map((s) => {
            const assets = assetsByCat(breakdownByDate.get(s.date));
            const byCat: Record<string, string> = {};
            for (const key of stackCategories) {
              const value = assets[key];
              if (value) byCat[key] = value.toFixed(2);
            }
            return { ...s, byCat };
          });

    // Accounts in the selected categories (grouped by account type).
    const accounts = categories
      ? valuation.accounts.filter((a) => categories.includes(ACCOUNT_CATEGORY[a.type]))
      : valuation.accounts;

    // Current headline value: total, or the category's accounts split by sign into
    // the same three honest columns a whole-portfolio valuation carries. This used
    // to assume a category holds no debt and write `gross = net` with liabilities
    // at zero, which read a negative gross for the one category that is nothing but
    // debt. Splitting costs nothing for the asset categories — every balance is
    // positive there, so the numbers are unchanged.
    const netWorth = categories
      ? (() => {
          let assets = new Decimal(0);
          let debts = new Decimal(0);
          for (const a of accounts) {
            const v = new Decimal(a.valueEur);
            if (v.isNegative()) debts = debts.plus(v.abs());
            else assets = assets.plus(v);
          }
          return {
            gross: assets.toFixed(2),
            liabilities: debts.toFixed(2),
            net: assets.minus(debts).toFixed(2),
          };
        })()
      : valuation.netWorth;

    return {
      window,
      // What was asked for, in the shape it was asked in. `all` is the empty filter and
      // not a category, so it stays the one word it always was rather than becoming a
      // list of eight the caller would have to recognise.
      category: categories ? categories.join(',') : 'all',
      categories,
      netWorth,
      // The freshness of the headline figure, recomputed on the filtered accounts
      // so it describes the number actually on screen and not the whole portfolio.
      pricing: categories ? freshnessOf(accounts) : valuation.pricing,
      allocation: valuation.allocation,
      accounts,
      series: drawnSeries,
      // The asset categories the drawn points hold something under, in the order a
      // stack lays them out. Null when the curve is one category already, which is
      // what tells the header not to offer a decomposition of it.
      stackCategories,
      // What the curve rests on, as opposed to `pricing`, which describes the
      // headline figure of today. Null when no drawn point is known incomplete.
      seriesGap,
      // Null when every drawn point rested on a quantity that was really held.
      seriesAssumption,
      change,
      changeGross,
      // Whether the two figures beside the curve had every movement of the period
      // handed to them. False on a filter whose pot mixes dated flows with typed
      // balances (see `contributions`), and on the whole wealth, where no deposit from
      // outside every tracked account is dated anywhere in this product. The whole
      // wealth nets its own transfers, so the card only says this of a filter: money
      // crossing into a subset is money from somewhere the subset does not show.
      flowsKnown: categories !== null && categories.every(categoryRecordsDatedFlows),
    };
  }

  /**
   * The money the reader moved into or out of the selected categories, on the day they
   * moved it.
   *
   * A dated lot is the only movement of this kind the product records: the reconstructed
   * history values a line at the quantity its lots say was held that day (see
   * SnapshotsService.reconstruct), so the day a buy lands the category steps up by what
   * was bought, with no market move behind it. That step is exactly what has to come out
   * of a variation before it can be called a gain, and it is the same quantity the
   * performance page already subtracts to separate `gainEur` from `apports`, so the two
   * pages cannot disagree about what a contribution is.
   *
   * Scoped to the accounts of the selected categories, because that is the boundary the
   * money crossed. Whole-portfolio (`categories` null) gets nothing on purpose: a buy takes
   * cash out of a current account the same reader is tracking, so the net worth already
   * nets it out, and subtracting it again would take a real 24 205 down to 14 195 and
   * count the transfer twice. What a whole net worth would need is the household savings
   * that came in from outside every tracked account, and nothing in this product records
   * those with a date. The performance page names that split (`apports` against `gainEur`)
   * off the invested bucket, which is where it can be told honestly.
   *
   * And nothing either for a set that mixes a category whose flows are dated with one
   * whose flows are not. `categoryRecordsDatedFlows` already refuses that mix inside a
   * single category, all-or-nothing, and a set of categories is one pot for exactly the
   * reason its docblock gives -- it names this very pair. Livrets with Crypto would
   * otherwise subtract every coin bought and none of the savings paid into the livret,
   * then label the remainder "hors vos versements": a correction that names itself while
   * only half done. Handed no flow, `computeWindowChange` degrades to the plain move of
   * the value, which is something the product can honestly say about that pot, and
   * `flowsKnown` in the payload is how the card says so on screen.
   */
  private async contributions(userId: string, categories: string[] | null): Promise<PeriodFlow[]> {
    if (!categories || !categories.every(categoryRecordsDatedFlows)) return [];
    const types = Object.keys(ACCOUNT_CATEGORY).filter((t) =>
      categories.includes(ACCOUNT_CATEGORY[t]),
    );
    if (types.length === 0) return [];
    const trades = await this.prisma.trade.findMany({
      where: { userId, account: { type: { in: types } } },
      orderBy: LOT_ORDER,
      select: { date: true, side: true, amount: true },
    });
    // A buy is money in, a sell money out, and the stored amount is unsigned on both.
    return trades.map((t) => {
      const amount = new Decimal(t.amount.toString()).abs();
      return { date: t.date, amount: (t.side === 'sell' ? amount.neg() : amount).toString() };
    });
  }
}
