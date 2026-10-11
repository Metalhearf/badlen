import { Injectable, Optional } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  benchmarkOf,
  categoryLabel,
  DEFAULT_GROWTH_RATE_PCT,
  type BenchmarkIndex,
  type Locale,
} from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { EtfPriceService } from '../integrations/etf-price.service';
import { monthKey, ymd } from '../common/date-utc';
import { isValuationCurrency } from '../common/valuation-currency';
import {
  isIncomplete,
  seriesGapOf,
  seriesAssumptionOf,
  type SeriesGap,
  type SeriesAssumption,
} from '../accounts/snapshot-pricing';
import { bringsItsCost, latestPriceMap } from '../accounts/counted-cost';
import {
  assetsByCat,
  categoriesHoldingAssets,
  readByCat as readByCatDecimal,
  WEALTH_CATEGORIES,
  type WealthCategory,
} from '../accounts/snapshot-breakdown';
import { round2 } from '../common/num';
import {
  type LotBook,
  type LotRow,
  heldFees,
  lotBooks,
  lotSign,
  readLots,
} from '../common/lot-quantity';
import { isInvestedAccount } from '../fees/invested-book';
import {
  CASH_CATEGORIES,
  INVESTED_CATEGORIES,
  MILESTONE_STEPS,
  type AnalyticsResponse,
  type MilestoneStep,
  type AnnualPerfRow,
  type Benchmark,
  type BenchmarkPoint,
  type DriftPoint,
  type Drawdown,
  type DrawdownPoint,
  type LotCoverage,
  type Milestone,
  type MonthlyPerfRow,
  type PerformanceResponse,
  type SeriesPoint,
} from './dto';

// Exact for the invested portfolio: every account filed under 'investissement', whole.
// Crypto has dated lots too but its value lives in its own category, so its flows would
// sit without matching value in `invested`.
const PERF_NOTE: Record<Locale, string> = {
  fr: 'Performance du portefeuille investi (Actions & fonds : PEA, assurance-vie et CTO, lots datés réels). La crypto est exclue de ce calcul (catégorie distincte).',
  en: 'Performance of the invested portfolio (Stocks & Funds: PEA, life insurance and securities account, real dated lots). Crypto is excluded from this calculation (separate category).',
};

/**
 * The annual risk-free rate the Sharpe ratio is measured against, in percent.
 *
 * A placeholder: a real risk-free rate is read at a maturity and moves, and this names no
 * maturity, so `?rate=` takes a better one from any caller. Beside its one reader rather
 * than in `@badlen/shared`, the rule `external-rules.ts` states. The response carries the
 * rate it used and the tile interpolates it, so the two cannot part company.
 */
const DEFAULT_RISK_FREE_PCT = 2;

// Minimal shape we read from a NetWorthSnapshot row.
interface SnapshotRow {
  date: Date;
  net: { toString(): string };
  // Outstanding debts at that date, as a positive number. Absent on rows selected
  // by performance(), which does not need it.
  liabilities?: { toString(): string } | null;
  breakdown: unknown;
}

// Minimal shape we read from a Trade row: the contributions want the dated amounts, the
// cost-of-ownership figure wants the per-line fee book, and LotRow is what walks that.
type TradeRow = LotRow;

/**
 * Whether a JSON column holds an object whose fields can be read one by one. The
 * preferences blob is written by other builds and by hand, so what comes back is
 * whatever was stored, array and null included.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

@Injectable()
export class AnalyticsService {
  // etfPrice is optional so unit tests can construct the service with only a
  // fake Prisma; when absent the benchmark is simply skipped (returns null).
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly etfPrice?: EtfPriceService,
  ) {}

  async build(userId: string, rate?: number, locale: Locale = 'fr'): Promise<AnalyticsResponse> {
    const effectiveRate = rate === undefined || Number.isNaN(rate) ? DEFAULT_GROWTH_RATE_PCT : rate;

    const snapshots: SnapshotRow[] = await this.prisma.netWorthSnapshot.findMany({
      where: { userId },
      orderBy: { date: 'asc' },
      select: { date: true, net: true, liabilities: true, breakdown: true },
    });

    // The rung this reader set for themselves, if any. Read here rather than taken as a
    // query parameter so the ladder has one author: the browser would otherwise be free
    // to ask for a figure the account never agreed to, and a second screen reading the
    // same ladder would have to remember to send it.
    const customMilestone = await this.readCustomMilestone(userId);

    // Downsample daily snapshots to the last one of each calendar month.
    const monthly = lastPerMonth(snapshots);

    // Which categories ever hold an asset across the whole series. A category that
    // only ever sits in the red (an overdrawn current account) is not part of the
    // asset mix and would advertise a band the chart cannot draw.
    const categories = categoriesHoldingAssets(monthly.map((s) => s.breakdown)).map((key) => ({
      key,
      label: categoryLabel(key, locale),
    }));

    const series: SeriesPoint[] = [];
    const drift: DriftPoint[] = [];
    for (const s of monthly) {
      const date = ymd(s.date);
      const byCat = readByCat(s.breakdown);
      const total = Number(s.net.toString());
      const invested = sumCats(byCat, INVESTED_CATEGORIES);
      const cash = sumCats(byCat, CASH_CATEGORIES);
      series.push({
        date,
        total: round2(total),
        titres: round2(invested),
        liquidites: round2(cash),
        // The gap between the stacked assets and the net line, named so the reader
        // is not left to guess why the two do not meet.
        dettes: round2(Math.abs(Number(s.liabilities?.toString() ?? 0))),
        // Whether the source of that day answered for every line. A point that was
        // taken while one did not is understated for good, and the curve has to draw
        // it differently or it reads as a fall that never happened.
        incomplete: isIncomplete(s.breakdown),
      });

      // Allocation percentages over gross assets, the one denominator this app divides
      // by. A category in the red is a debt: out of the denominator and out of the bands,
      // since a stacked chart cannot draw a negative share.
      const assets = assetsByCat(s.breakdown);
      const grossAssets = Object.values(assets).reduce((acc, v) => acc + v.toNumber(), 0);
      const byCatPct: DriftPoint['byCat'] = {};
      for (const key of categories) {
        const value = assets[key.key]?.toNumber() ?? 0;
        byCatPct[key.key] = grossAssets > 0 ? round2((value / grossAssets) * 100) : 0;
      }
      drift.push({ date, byCat: byCatPct });
    }

    const drawdown = computeDrawdown(series);
    const milestones = computeMilestones(snapshots, effectiveRate, customMilestone);

    return {
      rate: effectiveRate,
      categories,
      series,
      drift,
      drawdown,
      milestones,
      seriesGap: gapOfMonths(monthly),
      // And which of them were never really held: every chart of this page is drawn
      // over the full reconstructed history, whose oldest points value a line with
      // no dated lot at the quantity held today.
      seriesAssumption: assumptionOfMonths(monthly),
    };
  }

  /**
   * The rung this reader set for themselves. Read as a Decimal and never through a double,
   * because it is money and the ladder sorts it against the defaults. Anything the column
   * carries that this build cannot read is no rung at all, so a preferences blob written
   * elsewhere cannot stop the page drawing.
   */
  private async readCustomMilestone(userId: string): Promise<Decimal | null> {
    const row = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { preferences: true },
    });
    const prefs: unknown = row?.preferences;
    if (!isRecord(prefs)) return null;
    const raw = prefs.customMilestone;
    if (typeof raw !== 'string' || raw.trim() === '') return null;
    let amount: Decimal;
    try {
      amount = new Decimal(raw);
    } catch {
      return null;
    }
    return amount.isFinite() && amount.gt(0) ? amount : null;
  }

  // Money-weighted (IRR) and time-weighted (TWR) returns, volatility, Sharpe, a monthly
  // heatmap, an annual table and a drawdown. PERF_NOTE says which accounts these figures
  // are made of.
  async performance(
    userId: string,
    riskFreePct?: number,
    locale: Locale = 'fr',
    benchmarkKey?: string,
  ): Promise<PerformanceResponse> {
    const rf =
      riskFreePct === undefined || Number.isNaN(riskFreePct) ? DEFAULT_RISK_FREE_PCT : riskFreePct;

    const { snapshots, trades, heldAssets, prices } = await this.readPerfSources(userId);
    // The same average-cost book the positions page and the cost basis are walked from. Read
    // here for the fees alone, which is why it is keyed on the line and not on the security:
    // an ETF held on a PEA and on a securities account has one fee history each.
    const books = lotBooks(trades);
    const investedLines = investedLinesOf(heldAssets);
    // The lines the money-in is allowed to describe: the ones whose value is counted. A
    // line nothing quotes weighs zero in `investedValue`, so a cost counted against that
    // zero is a total loss on a line that has lost nothing; the rule is in
    // counted-cost.ts. Everything derived from the flows reads this narrowed list.
    const invested = investedLines.filter((h) => bringsItsCost(h, prices.has(h.assetId)));
    // And the ones it may not, counted so the page can state the reserve rather than
    // print a gain over part of a book as if it covered all of it.
    const linesWithoutPrice = investedLines.length - invested.length;
    const feesTotal = feesPaidOn(investedLines, books);

    const lotCoverage = coverageOf(invested, trades, linesWithoutPrice);
    const flowsKnown = invested.length > 0 && lotCoverage.linesWithoutLots === 0;

    const flows = datedFlows(flowsKnown ? trades : [], new Set(invested.map((h) => h.assetId)));
    const { byMonth: contribByMonth, total: lotContributions } = flows;

    const statedContributions = statedContributionsOf(invested, lotCoverage.linesWithLots);

    // Which of the two answered, so the card can say it beside the figure. The returns
    // below need the dates a cost basis does not carry, so they stay blank on this path and
    // the difference has to be legible rather than left for the reader to work out.
    const contributionsSource: 'lots' | 'costBasis' | null = flowsKnown
      ? 'lots'
      : statedContributions !== null
        ? 'costBasis'
        : null;
    const contributionsNet: number | null = flowsKnown ? lotContributions : statedContributions;

    // Month-end sampling shared with build(): one point per calendar month.
    const monthlySnaps = lastPerMonth(snapshots);
    const months = monthGrid(monthlySnaps, flows);
    // First purchase month. We keep the FULL history on every chart, but returns
    // before the first purchase are left null (the only invested value then is a
    // constant-quantity fallback on a tiny base, i.e. noise), so pre-investment
    // months render blank/flat instead of spurious.
    const firstContribKey = [...contribByMonth.keys()].sort()[0] ?? null;
    const firstContribIdx = firstContribKey
      ? months.findIndex((m) => m.monthKey >= firstContribKey)
      : -1;

    const lastSnapshot = snapshots.at(-1);
    const totalValue = lastSnapshot ? Number(lastSnapshot.net.toString()) : 0;
    const investedValue = months.at(-1)?.invested ?? 0;
    // The value the book has today less the money that went into it, the same arithmetic
    // on both paths.
    //
    // The two sides do not describe quite the same thing: `investedValue` is the whole
    // invested bucket, cash included, and the contributions are securities purchases. So
    // idle cash in an envelope sits in the value with no flow against it and reads as a
    // gain, which is the gap between this figure and the positions page's. The screen says
    // so. The same seam runs under the returns below, and it is right only while envelopes
    // are kept fully invested, which is the assumption this page makes.
    //
    // What the two sides may not do is describe different lines: the filter behind
    // `contributionsNet` closes that, and `lotCoverage` carries it to the page.
    const unrealizedGain = contributionsNet === null ? null : investedValue - contributionsNet;
    const unrealizedGainPct =
      unrealizedGain !== null && contributionsNet !== null && contributionsNet > 0
        ? round2((unrealizedGain / contributionsNet) * 100)
        : null;

    const returns = dietzReturns(months, firstContribIdx);

    const annualizedTtwr = chainedTwr(months, returns);

    const volatility = annualVolatility(months, returns);
    const ttwrPct = annualizedTtwr === null ? null : round2(annualizedTtwr * 100);
    // Both sides of the quotient as computed and not as printed: rounding a numerator and
    // dividing it by an unrounded denominator moves the ratio by a visible hundredth on a
    // quiet book.
    const sharpe =
      volatility !== null && volatility > 0 && annualizedTtwr !== null
        ? round2((annualizedTtwr * 100 - rf) / volatility)
        : null;

    const tri = annualIrr(flows, firstContribKey, months, investedValue);

    const monthly = twrHeatmap(months, returns);

    const monthlyNet = netWorthHeatmap(monthlySnaps);

    const annual = annualTable(months, flows.byYear, flowsKnown);

    const drawdownPerf = computePerfDrawdown(months, returns);

    // Last, and on purpose: every figure above is already settled, so which index the
    // reader picked cannot reach one of them. Only the comparison curve moves.
    const benchmark = await this.buildBenchmark(
      userId,
      benchmarkKey,
      months,
      returns,
      firstContribIdx,
    );

    return {
      summary: {
        totalValue: round2(totalValue),
        investedValue: round2(investedValue),
        contributionsNet: contributionsNet === null ? null : round2(contributionsNet),
        contributionsSource,
        unrealizedGain: unrealizedGain === null ? null : round2(unrealizedGain),
        unrealizedGainPct,
        tri,
        ttwr: ttwrPct,
        volatility: volatility === null ? null : round2(volatility),
        sharpe,
        // The rate the Sharpe above was measured against, so the tile that explains it
        // names the figure really used rather than a second copy in a locale file.
        riskFreePct: rf,
        feesTotal: round2(feesTotal),
      },
      lotCoverage,
      monthly,
      monthlyNet,
      annual,
      drawdownPerf,
      benchmark,
      note: PERF_NOTE[locale],
      // Only the month-end points are chained into returns, so a source that was
      // down mid-month costs nothing here while one down on the last day of the
      // month costs two months of return.
      seriesGap: gapOfMonths(monthlySnaps),
      // The return math above is already silent unless every invested line carries
      // dated lots, so it never rests on an assumed quantity. The euro net-worth
      // heatmap is not: it is drawn over the whole history, reconstruction included.
      seriesAssumption: assumptionOfMonths(monthlySnaps),
    };
  }

  /** The four reads the performance page is computed from, and why each column is asked for. */
  private async readPerfSources(userId: string): Promise<PerfSources> {
    const snapshots: SnapshotRow[] = await this.prisma.netWorthSnapshot.findMany({
      where: { userId },
      orderBy: { date: 'asc' },
      select: { date: true, net: true, breakdown: true },
    });

    const trades: TradeRow[] = await readLots(this.prisma, {
      where: { userId },
      order: 'walk',
      select: {
        accountId: true,
        assetId: true,
        date: true,
        side: true,
        quantity: true,
        amount: true,
        fee: true,
      },
    });

    // Only count contributions for securities whose value is counted. A fully-sold line
    // has no Holding and is absent from the value series, so its buys would make the
    // contributions exceed the value; and a held line still has to weigh its real value,
    // which is `bringsItsCost` below.
    const heldAssets = await this.prisma.holding.findMany({
      where: { account: { userId } },
      select: {
        // A line is one account and one security, so the fee book of a line is looked up on
        // both: keyed on the security alone, an ETF held twice would be credited with the
        // other line's fees.
        accountId: true,
        assetId: true,
        // The amount the reader typed when they added the line: the same quantity as the
        // sum of its buy lots, to the date apart. It is what the contributions fall back
        // on when no lot exists at all (see statedContributions below), and it is read
        // for nothing else here.
        costBasis: true,
        feesTotal: true,
        // The day the reader declared the line dead, which `bringsItsCost` reads below:
        // such a line weighs its real value, zero, so its cost does come along and the
        // whole of it shows as the loss it is.
        worthlessAt: true,
        account: { select: { type: true } },
      },
    });
    // The newest usable quote of each security, read for one question: which lines weigh
    // their real value in `investedValue`. Same source and same filter as the valuation
    // the stored points were taken from, because a second reading of "is this line
    // priced" is how two screens come to disagree.
    const prices = await latestPriceMap(this.prisma, userId);
    return { snapshots, trades, heldAssets, prices };
  }

  /**
   * The reference index this reader is compared to, read from their stored preferences so
   * the choice follows the account onto another browser. The caller may name one for this
   * answer only, which is how the page that just changed the preference asks for the
   * matching curve without waiting on its own write.
   */
  private async readBenchmark(userId: string, requested?: string): Promise<BenchmarkIndex> {
    if (requested !== undefined) return benchmarkOf(requested);
    const row = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { preferences: true },
    });
    const prefs: unknown = row?.preferences;
    if (!isRecord(prefs)) return benchmarkOf(undefined);
    return benchmarkOf(prefs.benchmark);
  }

  /**
   * Compare the portfolio TWR index to a reference index over the SAME month-end dates,
   * both rebased to 100 on the first month they share; `baseMonth` says which.
   *
   * What is read is a tracker's price and not the index itself, in the one currency this
   * build values anything in: an index quoted elsewhere would put an exchange rate inside
   * the gap between the two curves, and a tracker runs a little under its index by its
   * ongoing charges, which the card says.
   *
   * Any failure yields null, and the page then draws the drawdown at full width.
   */
  private async buildBenchmark(
    userId: string,
    requested: string | undefined,
    months: { date: Date; monthKey: string }[],
    returns: (number | null)[],
    firstContribIdx: number,
  ): Promise<Benchmark | null> {
    if (!this.etfPrice || firstContribIdx < 0) return null;

    // Behind the guard above: a page with no comparison to draw has no reason to ask the
    // user row which index it would have drawn.
    const index = await this.readBenchmark(userId, requested);

    let history;
    try {
      history = await this.etfPrice.getHistory(index.ticker, 'max');
    } catch {
      return null;
    }
    if (!history || history.points.length === 0) return null;
    // A dollar series against a euro portfolio is a rate of exchange dressed as a
    // performance gap, and it is the one failure that would look like an answer.
    if (!history.currency || !isValuationCurrency(history.currency)) return null;

    // Last close of each calendar month, keyed YYYY-MM. Non-positive and non-finite
    // closes are dropped rather than divided by: a zero in the base month would scale
    // the whole curve to infinity, and a zero later would draw a fund that went to
    // nothing. Both are a broken quote, not a price.
    const closeByMonth = new Map<string, Decimal>();
    for (const p of history.points) {
      const close = new Decimal(p.close);
      if (close.isFinite() && close.gt(0)) closeByMonth.set(p.date.slice(0, 7), close);
    }

    // Portfolio investment era (from the first purchase month to the latest month).
    const era = months.slice(firstContribIdx);
    // Common start: the first era month for which we also have an index close. An index
    // whose history begins after the reader's first purchase shortens the comparison
    // instead of shifting one curve against the other, and `baseMonth` below is what
    // states the shorter window on screen.
    let start: { k: number; monthKey: string; close: Decimal } | null = null;
    for (const [k, m] of era.entries()) {
      const close = closeByMonth.get(m.monthKey);
      if (close !== undefined) {
        start = { k, monthKey: m.monthKey, close };
        break;
      }
    }
    if (start === null) return null;
    const { k: startK, monthKey: baseMonth, close: baseClose } = start;

    const series: BenchmarkPoint[] = [];
    // The index side is exact: a price divided by a price, scaled to a hundred, in
    // Decimal from the source's number to the two decimals of the answer. The portfolio
    // side compounds the monthly returns of the page above, which are computed in
    // doubles; wrapping them here would claim a precision they do not carry and would
    // move figures this page has always printed.
    let portfolioIndex = 100; // portfolio TWR index, 100 at the common start
    let indexValue = new Decimal(100); // reference index, 100 at the common start
    for (const [k, m] of era.entries()) {
      if (k < startK) continue;
      const globalIdx = firstContribIdx + k;
      // Compound the portfolio return into each month after the start.
      if (k > startK) {
        const r = returns[globalIdx];
        if (r !== null) portfolioIndex *= 1 + r;
      }
      // Carry the last index value forward when a month has no close.
      const close = closeByMonth.get(m.monthKey);
      if (close !== undefined) indexValue = close.div(baseClose).mul(100);
      series.push({
        date: ymd(m.date),
        index: round2(indexValue),
        portfolio: round2(portfolioIndex),
      });
    }
    if (series.length < 2) return null;

    return {
      key: index.key,
      label: index.label,
      proxy: index.proxy,
      proxyTicker: index.ticker,
      baseMonth,
      series,
      indexReturnPct: round2(indexValue.minus(100)),
      portfolioReturnPct: round2(portfolioIndex - 100),
    };
  }
}

/** What the performance page is computed from. */
interface PerfSources {
  snapshots: SnapshotRow[];
  trades: TradeRow[];
  heldAssets: PerfHolding[];
  prices: Awaited<ReturnType<typeof latestPriceMap>>;
}

/** The columns of a held line the performance page reads, and no more. */
interface PerfHolding {
  accountId: string;
  assetId: string;
  costBasis: { toString(): string } | null;
  feesTotal: { toString(): string } | null;
  worthlessAt: Date | null;
  account: { type: string };
}

/** One month end of the grid the whole page is chained on. */
interface PerfMonth {
  date: Date;
  monthKey: string;
  net: number;
  invested: number;
  contrib: number;
  weightedContrib: number;
}

/** The dated money-in, read off the lots, the three ways the page asks for it. */
interface DatedFlows {
  /** YYYY-MM -> net amount. */
  byMonth: Map<string, number>;
  /**
   * The same flows weighted by the share of their month they actually spend invested,
   * which is the denominator Modified Dietz asks for. See `dietzReturns`.
   */
  weightedByMonth: Map<string, number>;
  byYear: Map<number, number>;
  total: number;
}

/** The lines whose value the page counts: the invested category, and nothing else. */
function investedLinesOf(held: PerfHolding[]): PerfHolding[] {
  return held.filter((h) => isInvestedAccount(h.account.type));
}

/**
 * The brokerage the invested lines have paid, and nothing else: per line, the fees on
 * its dated lots as soon as it carries one and the typed amount otherwise.
 *
 * A fund's ongoing charges are a percentage on the Asset and nothing turns a TER into
 * euros already paid; the one place it becomes euros is the forward-looking projection
 * of FeesService.
 *
 * Over every invested line and not the priced ones: brokerage paid on a line nobody
 * quotes is brokerage the reader paid.
 */
function feesPaidOn(lines: PerfHolding[], books: Map<string, LotBook>): number {
  return lines.reduce((s, h) => {
    const fees = heldFees(h, books);
    return fees === null ? s : s + fees.toNumber();
  }, 0);
}

/**
 * What the dated flows rest on. A line with no lot contributes its value to `invested`
 * and nothing to the contributions, so a return computed over it books every euro
 * deposited as a market gain. Everything chronological needs every invested line to
 * carry lots.
 */
function coverageOf(
  invested: PerfHolding[],
  trades: TradeRow[],
  linesWithoutPrice: number,
): LotCoverage {
  const assetsWithLots = new Set(trades.map((t) => t.assetId).filter((id): id is string => !!id));
  const linesWithLots = invested.filter((h) => assetsWithLots.has(h.assetId)).length;
  return {
    investedLines: invested.length,
    linesWithLots,
    linesWithoutLots: invested.length - linesWithLots,
    linesWithoutPrice,
  };
}

/** Net investment contributions: a buy is money in (+), a sell is money out (-). */
function datedFlows(trades: TradeRow[], heldAssetIds: Set<string>): DatedFlows {
  const byMonth = new Map<string, number>();
  const weightedByMonth = new Map<string, number>();
  const byYear = new Map<number, number>();
  let total = 0;
  for (const t of trades) {
    // Skip lots of securities no longer held (not in the value series).
    if (!t.assetId || !heldAssetIds.has(t.assetId)) continue;
    const amount = Math.abs(Number(t.amount.toString()));
    const signed = lotSign(t.side) * amount;
    total += signed;
    const key = monthKey(t.date);
    byMonth.set(key, (byMonth.get(key) ?? 0) + signed);
    const year = t.date.getUTCFullYear();
    byYear.set(year, (byYear.get(year) ?? 0) + signed);
    // w = (D - day) / D: a euro paid in on the last day of the month earns nothing that
    // month and weighs nothing, one paid in on the first weighs almost the whole month.
    // The lot carries that day and this is the only place it is read.
    const daysInMonth = new Date(Date.UTC(year, t.date.getUTCMonth() + 1, 0)).getUTCDate();
    const weight = (daysInMonth - t.date.getUTCDate()) / daysInMonth;
    weightedByMonth.set(key, (weightedByMonth.get(key) ?? 0) + signed * weight);
  }
  return { byMonth, weightedByMonth, byYear, total };
}

/**
 * The same money-in, read off the amounts the reader typed, for a book that carries no
 * lot at all. A stated cost basis is the same quantity as the sum of a line's buy lots
 * less what selling took back out of it: undated, but exact.
 *
 * Only in the total absence of a lot, the hierarchy the rest of the domain holds (see
 * lot-quantity.ts), and only when every invested line carries an amount: one that does
 * not would understate the money-in by its whole cost.
 */
function statedContributionsOf(invested: PerfHolding[], linesWithLots: number): number | null {
  if (invested.length === 0 || linesWithLots !== 0) return null;
  let total = 0;
  for (const h of invested) {
    if (h.costBasis == null) return null;
    total += Number(h.costBasis.toString());
  }
  return total;
}

/** Month-end sampling shared with build(): one point per calendar month. */
function monthGrid(monthlySnaps: SnapshotRow[], flows: DatedFlows): PerfMonth[] {
  return monthlySnaps.map((s) => {
    const key = monthKey(s.date);
    const byCat = readByCat(s.breakdown);
    return {
      date: s.date,
      monthKey: key,
      net: Number(s.net.toString()),
      // The invested bucket of the breakdown, and nothing else: crypto and crowdlending
      // each have a bucket of their own, which is the scoping the contributions use, so
      // flows and value always describe the same accounts.
      invested: byCat.investissement ?? 0,
      contrib: flows.byMonth.get(key) ?? 0,
      weightedContrib: flows.weightedByMonth.get(key) ?? 0,
    };
  });
}

/**
 * Monthly investment return, Modified Dietz:
 * r[m] = (V[m] - V[m-1] - C[m]) / (V[m-1] + W[m]), where W is the month's flows each
 * weighted by the share of the month it stayed invested. Null if the denominator is
 * not positive.
 *
 * W and not C/2, which would be the simple Dietz: on a book being built that is no
 * rounding difference, because the months where a portfolio is created are the months
 * where the starting value is small and the flow is large.
 */
function dietzReturns(months: PerfMonth[], firstContribIdx: number): (number | null)[] {
  return months.map((m, i) => {
    const prev = i > 0 ? months[i - 1] : undefined;
    if (prev === undefined || firstContribIdx < 0 || i < firstContribIdx) return null;
    const denom = prev.invested + m.weightedContrib;
    if (denom <= 0) return null;
    return (m.invested - prev.invested - m.contrib) / denom;
  });
}

/**
 * The monthly returns chained, then annualized over the days the chain spans.
 *
 * Over the days and not over the number of chained returns, which is a count and not a
 * length of time: the last month is the running one, and a dropped month leaves the
 * elapsed time in place while lowering the count.
 */
function chainedTwr(months: PerfMonth[], returns: (number | null)[]): number | null {
  const chained = returns.filter((r): r is number => r !== null);
  let ttwrTotal = 1;
  for (const r of chained) ttwrTotal *= 1 + r;
  ttwrTotal -= 1;
  const spanDays = ttwrSpanDays(months, returns);
  return spanDays !== null && spanDays > 0 ? Math.pow(1 + ttwrTotal, 365 / spanDays) - 1 : null;
}

/**
 * The dispersion of the monthly returns on an annual footing. Two conventions the
 * tile carries: the sample deviation (n-1), and a base of twelve months.
 *
 * Over WHOLE months only: the last sampled point is today, so the trailing return
 * covers part of a month and, scaled as a whole one, lowers the spread of a set of
 * long observations. Leaving it out until the month closes is what makes two readings
 * a week apart comparable.
 *
 * Fewer than two whole months is no dispersion to measure and not a portfolio that
 * never moved: a zero reads as perfect stability.
 */
function annualVolatility(months: PerfMonth[], returns: (number | null)[]): number | null {
  const wholeMonthReturns = trailingMonthIsPartial(months) ? returns.slice(0, -1) : returns;
  const volSample = wholeMonthReturns.filter((r): r is number => r !== null);
  return volSample.length >= 2 ? stdev(volSample) * Math.sqrt(12) * 100 : null;
}

/**
 * IRR cashflows over the investment era only, so the rate is not diluted over the
 * pre-investment years. The dated lots and nothing else: an IRR is a rate over time,
 * so a money-in with no date cannot enter it.
 *
 * On a calendar grid and not on the sampled points: the k-th cashflow is discounted by
 * (1+i)^k, so k has to be a number of months elapsed, and a month with no stored point
 * would otherwise shorten the history for every flow after it.
 *
 * That the grid is monthly is a convention the tile carries: every flow is discounted
 * as if paid on its month's last day. The returns above do read the day, because their
 * denominator is a capital and not a discount.
 */
function annualIrr(
  flows: DatedFlows,
  firstContribKey: string | null,
  months: PerfMonth[],
  investedValue: number,
): number | null {
  if (!(flows.total > 0) || !firstContribKey) return null;
  // A book can carry purchases and no stored month end at all, and a grid needs both
  // ends: no last month, no cashflows, no rate.
  const lastMonth = months.at(-1);
  if (lastMonth === undefined) return null;
  const cashflows: number[] = [];
  for (let key = firstContribKey; key <= lastMonth.monthKey; key = addMonthKey(key, 1)) {
    cashflows.push(-(flows.byMonth.get(key) ?? 0));
  }
  const last = cashflows.pop();
  if (last === undefined) return null;
  cashflows.push(last + investedValue);
  // One point is a money-in and a value on the same day: no time, so no rate.
  const monthlyIrr = cashflows.length >= 2 ? solveIrr(cashflows) : null;
  if (monthlyIrr === null) return null;
  const annual = Math.pow(1 + monthlyIrr, 12) - 1;
  return Number.isFinite(annual) ? round2(annual * 100) : null;
}

/** Monthly heatmap grouped by year (TWR % per month, Jan..Dec). */
function twrHeatmap(months: PerfMonth[], returns: (number | null)[]): MonthlyPerfRow[] {
  const monthlyByYear = new Map<number, MonthlyPerfRow>();
  // The same returns before they were cut to two decimals for the cells. The year's
  // figure compounds these and not the cells: chaining twelve numbers each already
  // rounded carries every one of those roundings into the product. The cells are a
  // display; the year is a figure, so it is computed from what the months returned.
  const rawByYear = new Map<number, number[]>();
  months.forEach((m, i) => {
    const year = m.date.getUTCFullYear();
    let row = monthlyByYear.get(year);
    if (!row) {
      row = { year, values: Array<number | null>(12).fill(null), annual: null };
      monthlyByYear.set(year, row);
    }
    const r = returns[i];
    row.values[m.date.getUTCMonth()] = r === null ? null : round2(r * 100);
    if (r !== null) {
      const raw = rawByYear.get(year) ?? [];
      raw.push(r);
      rawByYear.set(year, raw);
    }
  });
  const monthly = [...monthlyByYear.values()].sort((a, b) => a.year - b.year);
  for (const row of monthly) {
    const raw = rawByYear.get(row.year) ?? [];
    if (raw.length === 0) {
      row.annual = null;
      continue;
    }
    let prod = 1;
    for (const r of raw) prod *= 1 + r;
    row.annual = round2((prod - 1) * 100);
  }
  return monthly;
}

// Net-worth change heatmap: month-over-month change of the WHOLE net worth
// in EUROS (salaries/savings + market), over the full history. Euros read
// more intuitively here than percentages on a small early base. Complements
// the invested-only TWR heatmap (in %), which starts at the first purchase.
function netWorthHeatmap(monthlySnaps: SnapshotRow[]): MonthlyPerfRow[] {
  const netByYear = new Map<number, MonthlyPerfRow>();
  let prevNet: number | null = null;
  for (const s of monthlySnaps) {
    const year = s.date.getUTCFullYear();
    let row = netByYear.get(year);
    if (!row) {
      row = { year, values: Array<number | null>(12).fill(null), annual: null };
      netByYear.set(year, row);
    }
    const net = Number(s.net.toString());
    // Start once the base is meaningful, to skip the near-zero early era.
    if (prevNet !== null && prevNet >= 1000) {
      row.values[s.date.getUTCMonth()] = round2(net - prevNet);
    }
    prevNet = net;
  }
  let monthlyNet = [...netByYear.values()].sort((a, b) => a.year - b.year);
  for (const row of monthlyNet) {
    const present = row.values.filter((v): v is number => v !== null);
    row.annual = present.length === 0 ? null : round2(present.reduce((a, b) => a + b, 0));
  }
  const firstNetIdx = monthlyNet.findIndex((r) => r.values.some((v) => v !== null));
  monthlyNet = firstNetIdx >= 0 ? monthlyNet.slice(firstNetIdx) : [];
  return monthlyNet;
}

// The first and last month end a year holds, both figures together: a year the months
// carry has all four, which is what spares the lookups below their assertions.
interface YearBounds {
  firstNet: number;
  endNet: number;
  firstInvested: number;
  endInvested: number;
}

// Annual whole-portfolio table over the FULL history: start and end are net worth,
// `gainEur` is the equity market gain, `apports` the rest of the net-worth change
// (household savings and every move outside the invested bucket), and `perfPct` the
// organic equity gain over the starting net worth.
function annualTable(
  months: PerfMonth[],
  contribByYear: Map<number, number>,
  flowsKnown: boolean,
): AnnualPerfRow[] {
  const bounds = new Map<number, YearBounds>();
  for (const m of months) {
    const year = m.date.getUTCFullYear();
    const b = bounds.get(year);
    if (b === undefined) {
      bounds.set(year, {
        firstNet: m.net,
        endNet: m.net,
        firstInvested: m.invested,
        endInvested: m.invested,
      });
    } else {
      b.endNet = m.net;
      b.endInvested = m.invested;
    }
  }
  return [...bounds.entries()]
    .sort(([a], [b]) => a - b)
    .map(([year, b]) => {
      const previous = bounds.get(year - 1);
      const endNet = b.endNet;
      const startNet = previous?.endNet ?? b.firstNet;
      const endInvested = b.endInvested;
      const startInvested = previous?.endInvested ?? b.firstInvested;
      const contributions = contribByYear.get(year) ?? 0;
      // Without the lots there is no way to tell a market gain from money paid in:
      // the whole rise of the invested value would be booked as gain and the
      // household savings column would fall to zero.
      const gainEur = flowsKnown ? endInvested - startInvested - contributions : null;
      const householdFlow = gainEur === null ? null : endNet - startNet - gainEur;
      const perfPct = gainEur !== null && startNet > 0 ? round2((gainEur / startNet) * 100) : null;
      return {
        year,
        start: round2(startNet),
        end: round2(endNet),
        perfPct,
        gainEur: gainEur === null ? null : round2(gainEur),
        apports: householdFlow === null ? null : round2(householdFlow),
      };
    });
}

// Keep only the last snapshot of each YYYY-MM (input must be ascending by date).
function lastPerMonth(rows: SnapshotRow[]): SnapshotRow[] {
  const byMonth = new Map<string, SnapshotRow>();
  for (const row of rows) {
    byMonth.set(monthKey(row.date), row);
  }
  return [...byMonth.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
}

/**
 * The freshness the sampled month-end points recorded on the day they were taken.
 * Only the sampled rows count: they are the ones every chart of the page draws
 * and every return is chained from.
 */
function gapOfMonths(rows: SnapshotRow[]): SeriesGap | null {
  return seriesGapOf(rows.map((r) => ({ date: ymd(r.date), breakdown: r.breakdown })));
}

/**
 * The quantities the same sampled points rested on. A month end taken from the
 * reconstruction, on a line with no dated lot, is the value of today's quantity at
 * that month's price: a portfolio the reader may not have owned yet.
 */
function assumptionOfMonths(rows: SnapshotRow[]): SeriesAssumption | null {
  return seriesAssumptionOf(rows.map((r) => ({ date: ymd(r.date), breakdown: r.breakdown })));
}

// breakdown.byCat as this page reads it: one number per category, signed, missing
// keys absent. The euro figures of this page are chart coordinates and ratios, not
// amounts anything is paid from, so they leave the shared Decimal reading here.
function readByCat(breakdown: unknown): Partial<Record<WealthCategory, number>> {
  const out: Partial<Record<WealthCategory, number>> = {};
  const byCat = readByCatDecimal(breakdown);
  for (const key of WEALTH_CATEGORIES) {
    const value = byCat[key];
    if (value !== undefined) out[key] = value.toNumber();
  }
  return out;
}

function sumCats(byCat: Partial<Record<WealthCategory, number>>, keys: WealthCategory[]): number {
  return keys.reduce((acc, k) => acc + (byCat[k] ?? 0), 0);
}

/**
 * Percentage below the running peak of the net series (dd <= 0).
 *
 * No ratio while the running peak is not positive, and null rather than zero. A net worth
 * starts in the red for a whole class of reader, a first flat bought on credit, and a zero
 * there prints as "at your high" beside a fall they lived through. Dividing by the
 * negative peak would flip the sign and read as a rise.
 */
function computeDrawdown(series: SeriesPoint[]): Drawdown {
  const points: DrawdownPoint[] = [];
  let peak = -Infinity;
  for (const p of series) {
    if (p.total > peak) peak = p.total;
    const dd = peak > 0 ? round2(((p.total - peak) / peak) * 100) : null;
    points.push({ date: p.date, dd });
  }
  return summarizeDrawdown(points);
}

/** The last point and the deepest of a drawdown series, both null when none has a ratio. */
function summarizeDrawdown(points: DrawdownPoint[]): Drawdown {
  const measured = points.map((p) => p.dd).filter((dd): dd is number => dd !== null);
  return {
    current: points.at(-1)?.dd ?? null,
    max: measured.length > 0 ? Math.min(...measured) : null,
    series: points,
  };
}

/** One rung of the ladder before it is dated: the figure itself, and what it stands for. */
interface Rung {
  amount: Decimal;
  share: number | null;
  custom: boolean;
}

/**
 * The default rungs with the reader's own slid in where it belongs.
 *
 * A figure landing exactly on a default takes that default over rather than adding a
 * second dot at the same place: two dots on one figure read as a rendering fault, not as
 * agreement between the reader and the distribution.
 */
function ladder(custom: Decimal | null): Rung[] {
  const rungs: Rung[] = MILESTONE_STEPS.map((step: MilestoneStep) => ({
    amount: new Decimal(step.threshold),
    share: step.share,
    custom: false,
  }));
  if (!custom) return rungs;
  const onDefault = rungs.find((rung) => rung.amount.eq(custom));
  if (onDefault) {
    onDefault.custom = true;
    return rungs;
  }
  rungs.push({ amount: custom, share: null, custom: true });
  rungs.sort((a, b) => a.amount.comparedTo(b.amount));
  return rungs;
}

function computeMilestones(
  snapshots: SnapshotRow[],
  rate: number,
  custom: Decimal | null,
): Milestone[] {
  // Read once rather than once per rung: the comparison below runs over the whole history
  // for every rung, and a daily history is thousands of points.
  const history = snapshots.map((s) => ({ date: s.date, net: new Decimal(s.net.toString()) }));
  const last = history[history.length - 1];
  const latestNet = last?.net ?? new Decimal(0);
  const latestDate = last?.date ?? new Date();

  return ladder(custom).map((rung) => {
    // The wire carries every amount of this response as a number, so the rung converts
    // here and only here; the comparisons above and below it stay in Decimal.
    const shape = { threshold: rung.amount.toNumber(), share: rung.share, custom: rung.custom };
    // reached = month of the first snapshot at or above the threshold.
    const first = history.find((s) => s.net.gte(rung.amount));
    if (first) {
      return { ...shape, reached: monthKey(first.date), projected: null };
    }
    // Project forward from the latest net at a constant annual growth rate. A net worth at
    // zero or in the red has no ratio to grow, so it gets no date rather than a division by
    // zero or a logarithm of a negative; `monthsToReach` holds that rule and the ceiling
    // that keeps a near-zero rate from dating a rung past what a Date can hold.
    const months = monthsToReach(latestNet, rung.amount, rate);
    const projected = months === null ? null : monthKey(addMonthsUtc(latestDate, months));
    return { ...shape, reached: null, projected };
  });
}

/**
 * A projection that lands further out than this gets no date at all.
 *
 * Not a taste: `rate` is any number the route accepts, and a rate a hair above zero sends
 * the logarithm below past what `Date.UTC` can hold, so `toISOString` throws and the whole
 * route answers 500 for one query parameter. A thousand years is far past any figure worth
 * printing, and the rung then says nothing, which the ladder draws as a dash.
 */
const PROJECTION_MONTHS_MAX = 12_000;

/**
 * The months from today's net worth to a rung, at a constant annual rate: the first month
 * the reader is at or above it, the same rule `reached` reads off the history.
 *
 * The rounding is the whole of this function. Read to the nearest month, a rung is dated
 * the month before it is crossed about half the time, and a date under a figure says "this
 * is when you have it", which is a promise the model does not make.
 *
 * In Decimal and not in doubles, because `ln` of a ratio of two amounts is where a double
 * loses the digits deciding which side of a month boundary the answer falls. The
 * six-decimal rounding before the ceiling is for the rung landing exactly on a month:
 * without it a logarithm one ulp over an integer costs a whole month.
 *
 * Null when the rung is out of reach in any readable time (see `PROJECTION_MONTHS_MAX`).
 */
export function monthsToReach(net: Decimal, rung: Decimal, rate: number): number | null {
  if (!net.gt(0) || rate <= 0) return null;
  const growth = new Decimal(rate).div(100).plus(1);
  const months = rung.div(net).ln().div(growth.ln()).mul(12);
  if (!months.isFinite()) return null;
  const whole = months.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).ceil();
  if (whole.lt(0) || whole.gt(PROJECTION_MONTHS_MAX)) return null;
  return whole.toNumber();
}

/**
 * The days a chain of monthly returns actually spans: from the month end its first
 * return is measured from to the month end of its last one.
 *
 * A chained return of index i compares month i to month i-1, so the chain starts at the
 * point BEFORE the first non-null return and ends on the point of the last one. Null
 * months inside carry the index forward (the drawdown does the same), so they stay
 * inside the span: they are time the reader lived through, not time removed.
 *
 * Null when nothing is chained, and null rather than zero: no elapsed time is no rate.
 */
export function ttwrSpanDays(months: { date: Date }[], returns: (number | null)[]): number | null {
  const first = returns.findIndex((r) => r !== null);
  if (first < 1) return null;
  let last = -1;
  for (let i = returns.length - 1; i >= first; i -= 1) {
    if (returns[i] !== null) {
      last = i;
      break;
    }
  }
  // The two arrays are read side by side, and nothing in the signature says they are the
  // same length: a return with no point against it spans nothing.
  const fromMonth = months[first - 1];
  const toMonth = months[last];
  if (fromMonth === undefined || toMonth === undefined) return null;
  const from = fromMonth.date.getTime();
  const to = toMonth.date.getTime();
  return to > from ? (to - from) / 86_400_000 : null;
}

/**
 * Whether the last chained return covers less than a whole month, which is the running
 * month of a live book: the series is sampled to one point a month and its last point is
 * today, so on any day but the last of the month that trailing return is a stub.
 *
 * Measured on the interval and not on the day of the month, because the sampling only
 * promises the LAST point of each calendar month and a history can be stored on the
 * first: the demonstration book carries month starts for its seeded years, and a point on
 * the 1st closes a whole month of the point on the 1st before it. What the deviation
 * needs to know is whether a month of time elapsed, so that is what is asked.
 *
 * The day of the month is clamped to the length of the following month, or a point on a
 * 31st would call the 28 February after it partial when it is a whole month.
 */
export function trailingMonthIsPartial(months: { date: Date }[]): boolean {
  const previous = months.at(-2);
  const latest = months.at(-1);
  if (previous === undefined || latest === undefined) return false;
  const prev = previous.date;
  const last = latest.date;
  const year = prev.getUTCFullYear();
  const month = prev.getUTCMonth();
  const daysInNext = new Date(Date.UTC(year, month + 2, 0)).getUTCDate();
  const aMonthOn = Date.UTC(year, month + 1, Math.min(prev.getUTCDate(), daysInNext));
  return last.getTime() < aMonthOn;
}

/** `YYYY-MM` plus n calendar months, so a cashflow grid can step over a missing month. */
function addMonthKey(key: string, n: number): string {
  const year = Number(key.slice(0, 4));
  const month = Number(key.slice(5, 7));
  return monthKey(new Date(Date.UTC(year, month - 1 + n, 1)));
}

// Sample standard deviation (n-1). Callers ensure at least 2 points.
function stdev(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1);
  return Math.sqrt(variance);
}

// Monthly IRR by bisection: find i where NPV(cashflows) = 0. Returns null if no
// sign change can be bracketed or the search does not converge.
function solveIrr(cashflows: number[]): number | null {
  const npv = (i: number) => cashflows.reduce((acc, cf, k) => acc + cf / Math.pow(1 + i, k), 0);
  // Start the lower bracket at -90%/month and walk it toward 0 until the NPV is
  // finite: for a long history, (1+i)^k underflows near -100%/month and blows the
  // NPV up to Infinity, which would otherwise abort the solve.
  let lo = -0.9; // -90% monthly (practically -100% annual)
  let hi = 1.0; // 100% monthly, expanded below if needed
  let fLo = npv(lo);
  let shrink = 0;
  while (!Number.isFinite(fLo) && shrink < 40) {
    lo /= 2;
    fLo = npv(lo);
    shrink += 1;
  }
  let fHi = npv(hi);
  let expand = 0;
  while (fLo * fHi > 0 && hi < 100 && expand < 20) {
    hi *= 2;
    fHi = npv(hi);
    expand += 1;
  }
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || fLo * fHi > 0) return null;
  let mid = 0;
  for (let iter = 0; iter < 200; iter += 1) {
    mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (!Number.isFinite(fMid)) return null;
    if (Math.abs(fMid) < 1e-7) return mid;
    // Only the low end of the bracket carries its NPV forward: the sign test above
    // reads fLo alone, so tracking fHi past this point would be dead bookkeeping.
    if (fLo * fMid < 0) {
      hi = mid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return mid;
}

// Drawdown on the TWR performance index (excluding contributions). I starts at 100 and
// compounds by each monthly return; null months carry the index forward.
function computePerfDrawdown(months: { date: Date }[], returns: (number | null)[]): Drawdown {
  const points: DrawdownPoint[] = [];
  let index = 100;
  let peak = 100;
  months.forEach((m, i) => {
    const r = returns[i];
    if (r !== null && i > 0) index *= 1 + r;
    if (index > peak) peak = index;
    // The index starts at 100 and only ever multiplies by (1 + r), so its peak is
    // positive on every point: unlike the net worth above, this series has no under-water
    // era and the null branch of the summary is unreachable here.
    points.push({ date: ymd(m.date), dd: round2((index / peak - 1) * 100) });
  });
  return summarizeDrawdown(points);
}

function addMonthsUtc(date: Date, months: number): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  return d;
}
