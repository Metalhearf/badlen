import { Inject, Injectable } from '@nestjs/common';
import {
  accountCategoryOf,
  computeWindowChange,
  storedHistoryFits,
  categoryRecordsDatedFlows,
  recordsDatedFlows,
  type PeriodFlow,
} from '@badlen/shared';
import { Decimal } from 'decimal.js';
import { toDecimal } from '../prisma/columns';
import { DB, type Db } from '../prisma/db';
import { freshnessOf, ValuationService } from './valuation.service';
import { isIncomplete, seriesGapOf, seriesAssumptionOf } from './snapshot-pricing';
import { assetsByCat, categoriesHoldingAssets, sumOfCategories } from './snapshot-breakdown';
import { LOT_WALK, signedAmount } from '../common/lot-quantity';
import { latestPriceMap, lotsOfCountedLines } from './counted-cost';
import { AccountPerformanceService, typedCashFlows } from './account-performance.service';
import { ymd } from '../common/date-utc';
import type { AskedPeriod } from './period-param';

/** Builds the dashboard payload: valuation plus the net-worth series for the selected period/category. */
@Injectable()
export class DashboardService {
  constructor(
    private readonly valuation: ValuationService,
    @Inject(DB) private readonly db: Db,
    private readonly performance: AccountPerformanceService,
  ) {}

  /**
   * `composition` asks for the accounts filed under the selected categories as a second
   * decomposition of the curve. Off by default: it costs four reads and a valuation walk.
   */
  async build(
    userId: string,
    period: AskedPeriod,
    categories: string[] | null,
    composition = false,
    firstPointOnly = false,
  ) {
    const valuation = await this.valuation.computeForUser(userId);

    // `accountCategoryOf` and not the coarse type table, which would file paper real
    // estate with walls. Resolved first: the headline, its freshness and the lots the
    // variation subtracts are about these accounts.
    const accounts = categories
      ? valuation.accounts.filter((a) => categories.includes(accountCategoryOf(a)))
      : valuation.accounts;

    const snapshots = await this.db.orm.public.NetWorthSnapshot.where({ userId })
      .orderBy((s) => s.date.asc())
      .select('date', 'net', 'gross', 'breakdown')
      .all();
    const dates = snapshots.map((s) => ymd(s.date));

    // A filter the stored points cannot answer is valued instead (`storedHistoryFits`,
    // `curveOfCategories`).
    const valued =
      categories && !storedHistoryFits(valuation.accounts, categories)
        ? await this.performance.curveOfCategories(userId, categories, dates)
        : null;

    // The whole net and gross (stored columns), or the selected categories summed off the
    // same stored breakdown the decomposition is drawn from.
    const series = snapshots.map((s, i) => {
      const date = dates[i]!;
      // An understated point is drawn differently, or it reads as a real fall.
      const incomplete = isIncomplete(s.breakdown);
      if (valued) return valued[i]!;
      if (categories) {
        // Gross and net part company on a set holding a debt or an overdrawn account.
        const { gross, net } = sumOfCategories(s.breakdown, categories);
        return { date, net: net.toFixed(2), gross: gross.toFixed(2), incomplete };
      }
      return {
        date,
        net: toDecimal(s.net).toString(),
        gross: toDecimal(s.gross).toString(),
        incomplete,
      };
    });

    // One change per curve, over a series cut at the period's end: a plage ending in March
    // must not be measured to today's point.
    const endStr = period.end ? ymd(period.end) : null;
    const measured = endStr ? series.filter((s) => s.date <= endStr) : series;

    // What the reader paid into the accounts on screen, dated, so the variation is what
    // the market did.
    const { flows, unqualified } = await this.contributions(
      userId,
      categories,
      accounts,
      measured,
      period.start,
    );
    const now = new Date();
    const changeOver = (pick: (p: (typeof measured)[number]) => string) =>
      computeWindowChange(
        measured.map((s) => ({ date: s.date, value: pick(s) })),
        period.start,
        now,
        flows,
      );
    const change = changeOver((s) => s.net);
    const changeGross = changeOver((s) => s.gross);

    const startStr = period.start ? ymd(period.start) : null;
    const visibleSeries = startStr ? measured.filter((s) => s.date >= startStr) : measured;

    // Scoped to the visible window: a source that was down two years ago says nothing
    // about the month on screen.
    const visibleDates = new Set(visibleSeries.map((s) => s.date));
    const visiblePoints = snapshots
      .map((s) => ({ date: ymd(s.date), breakdown: s.breakdown }))
      .filter((s) => visibleDates.has(s.date));
    const seriesGap = seriesGapOf(visiblePoints);
    // A reconstructed point values a line with no dated lot at today's quantity, so the
    // left end of the curve can describe a portfolio the reader did not own yet.
    const seriesAssumption = seriesAssumptionOf(visiblePoints);

    // The asset categories each drawn point is made of, in euros, so the stack adds up
    // to the figure above it. Drawn points only; null under fewer than two bands. Nothing
    // when the curve was valued: the stored breakdown lacks those categories, and a stack
    // that does not add up to its total must not be drawn in silence.
    const holding = valued
      ? []
      : categoriesHoldingAssets(visiblePoints.map((p) => p.breakdown)).filter(
          (key) => !categories || categories.includes(key),
        );
    const stackCategories = holding.length < 2 ? null : holding;
    const breakdownByDate = new Map(visiblePoints.map((p) => [p.date, p.breakdown]));

    // One level finer, on exactly the days above: `compositionOf` values accounts by the
    // rule the stored history is written with, so the bands add up to the drawn figure.
    const accountComposition =
      composition && categories
        ? await this.performance.compositionOf(
            userId,
            categories,
            visibleSeries.map((s) => s.date),
          )
        : null;

    // The bands are recomputed while the curve is stored; where their sources do not
    // reach equally far the stack parts from the line, and the reader is told.
    const stackMismatch = accountComposition
      ? mismatchOf(visibleSeries, accountComposition.byDate)
      : null;

    // The loans financing the properties, so the net reading can draw the real estate net of
    // them. Only where both sides are on the drawing: a filter without the debts reads gross.
    const secured =
      stackCategories?.includes('immobilier') && (!categories || categories.includes('passif'))
        ? await this.performance.securedDebtOf(
            userId,
            visibleSeries.map((s) => s.date),
          )
        : null;

    const drawnSeries = visibleSeries.map((s, i) => {
      const point: (typeof visibleSeries)[number] & {
        byCat?: Record<string, string>;
        byAccount?: Record<string, string>;
        secured?: string;
      } = { ...s };
      if (stackCategories !== null) {
        const assets = assetsByCat(breakdownByDate.get(s.date));
        const byCat: Record<string, string> = {};
        for (const key of stackCategories) {
          const value = assets[key];
          if (value) byCat[key] = value.toFixed(2);
        }
        point.byCat = byCat;
        if (secured) {
          const owed = securedShare(
            secured[i]!,
            assets.immobilier ?? new Decimal(0),
            new Decimal(s.gross).minus(s.net),
          );
          if (owed.gt(0)) point.secured = owed.toFixed(2);
        }
      }
      if (accountComposition) point.byAccount = accountComposition.byDate[s.date] ?? {};
      return point;
    });

    // The category's accounts split by sign into the same three columns a whole valuation
    // carries, or the one category that is nothing but debt reads a negative gross.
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
      window: period.window,
      // `all` stays one word, not a list of eight to recognise.
      category: categories ? categories.join(',') : 'all',
      categories,
      netWorth,
      // Recomputed on the filtered accounts, to describe the number on screen.
      pricing: categories ? freshnessOf(accounts) : valuation.pricing,
      allocation: valuation.allocation,
      accounts,
      series: firstPointOnly ? drawnSeries.slice(0, 1) : drawnSeries,
      // In stack order. Null when the curve is one category already.
      stackCategories,
      // In no particular order; null when not asked for or nothing to take apart. Past ten
      // bands the smallest fold into one (`AccountPerformanceService.compositionOf`).
      stackAccounts: accountComposition?.bands ?? null,
      // Null when the bands add up or were not asked for. See `mismatchOf`.
      stackMismatch,
      // What the curve rests on; `pricing` describes today's headline figure.
      seriesGap,
      // Null when every drawn point rested on a quantity that was really held.
      seriesAssumption,
      change,
      changeGross,
      // Whether every movement of the period was handed to the two figures. False on a
      // pot mixing dated flows with typed balances, and on the whole wealth, where outside
      // deposits are dated nowhere.
      flowsKnown:
        categories !== null && categories.every(categoryRecordsDatedFlows) && !unqualified,
    };
  }

  /**
   * The dated lots of the selected categories, so a buy comes out of the variation, and the
   * steps of their typed cash, as the account's own variation reads them (`typedCashFlows`).
   * Nothing for the whole portfolio, where the cash side already nets a buy out, nor for a
   * set mixing dated and undated categories (`flowsKnown` says so on screen).
   */
  private async contributions(
    userId: string,
    categories: string[] | null,
    /** The accounts the headline was summed from, so membership cannot differ from it. */
    accounts: { id: string; type: string }[],
    measured: { date: string }[],
    start: Date | null,
  ): Promise<{ flows: PeriodFlow[]; unqualified: boolean }> {
    const none = { flows: [], unqualified: false };
    if (!categories || !categories.every(categoryRecordsDatedFlows)) return none;
    const ids = accounts.map((a) => a.id);
    if (ids.length === 0) return none;
    const trades = await this.db.orm.public.Trade.where({ userId })
      .where((t) => t.accountId.in(ids))
      .orderBy(LOT_WALK)
      .select('accountId', 'assetId', 'date', 'side', 'amount')
      .all();
    const lines = await this.db.orm.public.Holding.where((h) => h.accountId.in(ids))
      .select('accountId', 'assetId', 'worthlessAt')
      .all();
    const prices = await latestPriceMap(this.db, userId);
    const flows: PeriodFlow[] = lotsOfCountedLines(trades, lines, (id) => prices.has(id)).map(
      (t) => ({ date: t.date, amount: signedAmount(t).toString() }),
    );
    const dated = accounts.filter((a) => recordsDatedFlows(a.type)).map((a) => a.id);
    const balances = await this.db.orm.public.ManualBalance.where((b) => b.accountId.in(dated))
      .orderBy((b) => b.date.asc())
      .select('accountId', 'date', 'balance', 'changeKind')
      .all();
    let unqualified = false;
    for (const id of ids) {
      const steps = typedCashFlows(
        balances.filter((b) => b.accountId === id),
        measured,
        start,
      );
      flows.push(...steps.flows);
      unqualified ||= steps.unqualified;
    }
    return { flows, unqualified };
  }
}

/** Under ten drawn points, "more than a tenth" means "at least one". The 24h window draws two. */
const MIN_POINTS_FOR_A_RATIO = 10;

/**
 * By how much a per-account decomposition fails to add up to the curve, or null when it
 * can be read as one.
 *
 * - a point disagrees past one percent of the largest figure on screen: about two pixels
 *   on this chart, while a few cents of Decimal-against-stored-sum mean nothing;
 * - the sentence appears when more than a tenth of the drawn points disagree.
 *
 * The residual is not drawn as a band: it goes both ways, and a negative band reads as a
 * debt.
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
  // A curve that is zero all window long has no scale.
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

/**
 * How much of a day's debt the real-estate band can carry: the linked loans, never more than
 * the properties are worth (the band stops at zero) nor than the point's own debts, so the
 * stack top never falls below the net line. What is left stays the gap under the stack.
 */
function securedShare(linked: Decimal, property: Decimal, debts: Decimal): Decimal {
  return Decimal.max(0, Decimal.min(linked, property, debts));
}
