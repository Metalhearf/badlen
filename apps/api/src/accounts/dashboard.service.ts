import { Injectable } from '@nestjs/common';
import {
  accountCategoryOf,
  computeWindowChange,
  storedHistoryFits,
  windowStart,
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
import { AccountPerformanceService } from './account-performance.service';

/** Builds the dashboard payload: valuation plus the net-worth series for the selected window/category. */
@Injectable()
export class DashboardService {
  constructor(
    private readonly valuation: ValuationService,
    private readonly prisma: PrismaService,
    private readonly performance: AccountPerformanceService,
  ) {}

  /**
   * `composition` asks for the second decomposition of the drawn curve: not the asset
   * categories it stacks into, which every stored point already carries, but the accounts
   * filed under the selected categories. It is off by default and asked for by one screen
   * -- a category's Performance tab -- because it costs four table reads and a valuation
   * walk that the dashboard's own curve does not need, and because it decomposes a filter
   * rather than a whole wealth: taking the reader's entire net worth apart into fourteen
   * accounts is a chart nobody asked for.
   */
  async build(
    userId: string,
    window: TimeWindow,
    categories: string[] | null,
    composition = false,
  ) {
    const valuation = await this.valuation.computeForUser(userId);

    // Accounts in the selected categories, filed the way the reader sees them filed.
    //
    // `accountCategoryOf` and not `ACCOUNT_CATEGORY[a.type]`, which is the same correction
    // the wealth screen's own list and its allocation ring already carry: the coarse table
    // answers from the type alone, so it filed a share of paper real estate with a set of
    // walls. Under it a request for `papier` matched no account at all and a request for
    // `immobilier` matched the SCPI too, which made the figure on this route disagree with
    // the list of accounts the reader had just clicked through to get here.
    //
    // Resolved here, before anything is read off the history, because three of the answers
    // below are answers about these accounts and not about a category's name: the headline,
    // the freshness of it, and which lots the variation may subtract.
    const accounts = categories
      ? valuation.accounts.filter((a) => categories.includes(accountCategoryOf(a)))
      : valuation.accounts;

    const snapshots = await this.prisma.netWorthSnapshot.findMany({
      where: { userId },
      orderBy: { date: 'asc' },
      select: { date: true, net: true, gross: true, breakdown: true },
    });
    const dates = snapshots.map((s) => s.date.toISOString().slice(0, 10));

    // A filter the stored points cannot be read as a figure for is valued instead of read.
    // `storedHistoryFits` is that question asked of this reader's own accounts: the two
    // groupings differ on one shape, a share of paper real estate, so the stored breakdown
    // answers for `papier` and for `immobilier` exactly while the reader holds none. Every
    // other filter, and every reader who holds no such share, reads the stored points as
    // this route always has -- one curve, one arithmetic. See `curveOfCategories` for what
    // the valued days are built from and for why re-splitting the stored points is not the
    // answer.
    const valued =
      categories && !storedHistoryFits(valuation.accounts, categories)
        ? await this.performance.curveOfCategories(userId, categories, dates)
        : null;

    // Series value = the whole net worth and the whole gross (two distinct stored
    // columns: the header's net/gross toggle switches between these two curves), or
    // what the selected categories were worth together, read off the same stored
    // breakdown the decomposition below is drawn from. One category is that sum over a
    // set of one, which is what keeps the reader who ticks a single box on exactly the
    // curve the old single-choice filter drew.
    const series = snapshots.map((s, i) => {
      const date = dates[i]!;
      // Whether the sources answered for every line the day this point was taken.
      // The curve draws such a point differently, because a figure understated by a
      // source that was down is otherwise indistinguishable from a real fall.
      const incomplete = isIncomplete(s.breakdown);
      if (valued) return valued[i]!;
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
    const flows = await this.contributions(userId, categories, accounts);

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
    //
    // And nothing at all when the curve was valued rather than read: the stored breakdown
    // does not carry the categories such a filter names, so its bands would not be the
    // parts of the curve above them. A stack that does not add up to its own total is the
    // one thing this reading may not do in silence, and here it can simply not be offered.
    const holding = valued
      ? []
      : categoriesHoldingAssets(visiblePoints.map((p) => p.breakdown)).filter(
          (key) => !categories || categories.includes(key),
        );
    const stackCategories = holding.length < 2 ? null : holding;
    const breakdownByDate = new Map(visiblePoints.map((p) => [p.date, p.breakdown]));

    // The other way one curve comes apart, one level finer, and only where a screen asked
    // for it. Read on exactly the days above, so every band sits under a point of the
    // curve it decomposes: `compositionOf` values the accounts by the rule the stored
    // history is written with, which is what makes the bands add up to the drawn figure
    // rather than to a second opinion of it.
    const accountComposition =
      composition && categories
        ? await this.performance.compositionOf(
            userId,
            categories,
            visibleSeries.map((s) => s.date),
          )
        : null;

    // Whether that decomposition really adds up to the curve it decomposes, because
    // sometimes it cannot and the reader has to be told which. The bands are recomputed
    // from the balances and the prices; the curve is read off the stored points, whose
    // breakdown stops at the category. Where the two sources do not reach equally far -- a
    // history recorded before the accounts carried a run of figures, a stored point left
    // resting on a superseded balance -- the top of the stack parts company with the line
    // over it, and a stack that does not total the figure above it is the one thing this
    // reading may not do in silence.
    const stackMismatch = accountComposition
      ? mismatchOf(visibleSeries, accountComposition.byDate)
      : null;

    const drawnSeries = visibleSeries.map((s) => {
      const point: (typeof visibleSeries)[number] & {
        byCat?: Record<string, string>;
        byAccount?: Record<string, string>;
      } = { ...s };
      if (stackCategories !== null) {
        const assets = assetsByCat(breakdownByDate.get(s.date));
        const byCat: Record<string, string> = {};
        for (const key of stackCategories) {
          const value = assets[key];
          if (value) byCat[key] = value.toFixed(2);
        }
        point.byCat = byCat;
      }
      if (accountComposition) point.byAccount = accountComposition.byDate[s.date] ?? {};
      return point;
    });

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
      // The accounts the drawn points come apart into, in no particular order: the
      // drawing sorts them, as it sorts the categories above. Null when nothing was
      // asked for, and null too when there is nothing to take apart -- fewer than two
      // accounts on file under the filter, or fewer than two that ever carry anything
      // over the drawn days, which is the rule `stackCategories` follows one level up.
      // Past ten bands the smallest are already folded into one here; see
      // `AccountPerformanceService.compositionOf` for which keep their name.
      stackAccounts: accountComposition?.bands ?? null,
      // How far the bands fail to add up to the curve, when that is worth saying. Null
      // when they add up, and null too when nothing asked for them. See `mismatchOf`.
      stackMismatch,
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
  private async contributions(
    userId: string,
    categories: string[] | null,
    /** Exactly the accounts the figures beside the pill are about; resolved by `build`. */
    accounts: { id: string }[],
  ): Promise<PeriodFlow[]> {
    if (!categories || !categories.every(categoryRecordsDatedFlows)) return [];
    // The accounts themselves, and not a list of types built from the category names. The
    // type alone answered this correctly for as long as no category refined a type whose
    // flows are dated -- true today, and a coincidence rather than a rule: the day a
    // `crypto_wallet` is told apart the way a property already is, a type list hands this
    // pot the flows of both halves and subtracts a purchase the reader can see nowhere on
    // screen. Taking the very rows the headline was summed from costs no query and cannot
    // answer the membership question differently from the figure it corrects.
    const ids = accounts.map((a) => a.id);
    if (ids.length === 0) return [];
    const trades = await this.prisma.trade.findMany({
      where: { userId, accountId: { in: ids } },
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

/**
 * How many drawn points a tenth needs before it is a proportion at all: under ten, "more
 * than a tenth" says the same thing as "at least one point". The 24h window draws two.
 */
const MIN_POINTS_FOR_A_RATIO = 10;

/**
 * By how much a per-account decomposition fails to add up to the curve it decomposes, and
 * null when it adds up well enough to be read as one.
 *
 * Two thresholds rather than an exact comparison, stated here because both were chosen
 * against measurements rather than picked, plus a floor on the second of them
 * (`MIN_POINTS_FOR_A_RATIO`, above):
 *
 * - **a point disagrees when the gap exceeds one percent** of the largest figure on screen.
 *   The cent-exact test is the wrong one: the bands are a Decimal walk over prices and
 *   balances and the curve is a stored sum, so a rounding of a few cents is ordinary and
 *   means nothing. One percent is read off the drawing rather than chosen: this chart is
 *   224 px tall and a stack's baseline is a real zero, so one percent of the top figure is
 *   about two pixels -- just inside what an eye can separate from the total line's own
 *   1.5 px stroke. It therefore errs towards telling the reader about a gap they cannot
 *   quite see, which is the direction to err in.
 * - **the sentence appears when more than a tenth of the drawn points disagree**, because
 *   the question is whether the drawing can be trusted as a decomposition, not whether one
 *   day of it is off. Measured on two real histories: on a nine-year portfolio whose stored
 *   points spent three weeks resting on a superseded balance -- a defect fixed at its
 *   source, in `AccountsController.addBalance` -- every one of the five categories stays
 *   silent at every window, because 21 wrong points out of 3 444 are no reason to distrust
 *   nine years of exact bands; on the seeded demonstration, whose two passbooks carry three
 *   years of typed figures under a sixteen-year modelled curve, the savings category speaks
 *   at every window (287 of 309 points on the whole history, up to 14 983 EUR) because its
 *   decomposition claims the reader owned nothing for thirteen years.
 *
 * The residual is deliberately not turned into a band of its own. It goes both ways -- the
 * accounts can say more than the stored curve as well as less -- and a negative band in a
 * stack of positives is drawn under the axis, where it reads as a debt. Words carry both
 * signs and invent no quantity.
 */
function mismatchOf(
  series: { date: string; net: string }[],
  byDate: Record<string, Record<string, string>>,
): { points: number; of: number; worstEur: string } | null {
  if (series.length < MIN_POINTS_FOR_A_RATIO) return null;
  let scale = new Decimal(0);
  for (const s of series) {
    const value = new Decimal(s.net).abs();
    if (value.gt(scale)) scale = value;
  }
  // A curve that is zero all window long has no scale to take a percentage of, and a stack
  // of zeros has nothing to disagree about.
  if (scale.isZero()) return null;
  const floor = scale.mul('0.01');
  let points = 0;
  let worst = new Decimal(0);
  for (const s of series) {
    let sum = new Decimal(0);
    for (const value of Object.values(byDate[s.date] ?? {})) sum = sum.plus(value);
    const gap = sum.minus(s.net).abs();
    if (gap.gt(worst)) worst = gap;
    if (gap.gt(floor)) points++;
  }
  if (points * 10 <= series.length) return null;
  return { points, of: series.length, worstEur: worst.toFixed(2) };
}
