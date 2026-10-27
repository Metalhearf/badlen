import { Injectable, Optional } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  benchmarkOf,
  categoryLabel,
  DEFAULT_GROWTH_RATE_PCT,
  round2,
  type BenchmarkIndex,
  type Locale,
} from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { EtfPriceService, type EtfHistory } from '../integrations/etf-price.service';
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
import { type LotBook, type LotRow, heldFees, lotBooks, readLots } from '../common/lot-quantity';
import { isInvestedAccount } from '../fees/invested-book';
import {
  DEFAULT_RISK_FREE_PCT,
  annualTable,
  datedFlows,
  derivedMeasures,
  lastPerMonth,
  monthGrid,
  type PerfMonth,
} from './perf-math';
import {
  CASH_CATEGORIES,
  INVESTED_CATEGORIES,
  MILESTONE_STEPS,
  type AnalyticsResponse,
  type MilestoneStep,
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

/** How long a failed reference-index fetch is not retried. */
const INDEX_RETRY_MS = 15 * 60 * 1000;

// Exact for the invested portfolio: every account filed under 'investissement', whole.
// Crypto has dated lots too but its value lives in its own category, so its flows would
// sit without matching value in `invested`.
const PERF_NOTE: Record<Locale, string> = {
  fr: 'Performance du portefeuille investi (Actions & fonds : PEA, assurance-vie et CTO, lots datés réels). La crypto est exclue de ce calcul (catégorie distincte).',
  en: 'Performance of the invested portfolio (Stocks & Funds: PEA, life insurance and securities account, real dated lots). Crypto is excluded from this calculation (separate category).',
};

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
  /** Reference index closes by ticker, shared by every reader: they are public prices. */
  private readonly indexCache = new Map<
    string,
    { day: string; retryAt: number; history: Promise<EtfHistory | null> }
  >();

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
    const { total: lotContributions } = flows;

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

    // Month-end sampling shared with build(): one point per calendar month. The invested
    // bucket of the breakdown and nothing else: crypto and crowdlending each have a bucket
    // of their own, which is the scoping the contributions use, so flows and value always
    // describe the same accounts.
    const monthlySnaps = lastPerMonth(snapshots);
    const months = monthGrid(
      monthlySnaps.map((s) => ({
        date: s.date,
        net: Number(s.net.toString()),
        invested: readByCat(s.breakdown).investissement ?? 0,
      })),
      flows,
    );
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

    const measures = derivedMeasures(months, flows, investedValue, rf);
    const { returns, tri, ttwr, volatility, sharpe } = measures;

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
      measures.firstContribIdx,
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
        ttwr,
        volatility,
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
   * A tracker's daily closes, fetched at most once per UTC day and ticker: twenty years of
   * them move only by the last close. When Yahoo fails, the last series it gave stands
   * and the next try waits INDEX_RETRY_MS, rather than every visit waiting out the timeout.
   */
  private async indexHistory(userId: string, ticker: string): Promise<EtfHistory | null> {
    const today = ymd(new Date());
    const cached = this.indexCache.get(ticker);
    if (cached && (cached.day === today || Date.now() < cached.retryAt)) return cached.history;
    // The demo account never reaches out: it draws what a real reader's visit fetched.
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isDemo: true },
    });
    if (user?.isDemo) return cached?.history ?? null;

    const stale = cached?.history ?? Promise.resolve(null);
    const history = this.etfPrice!.getHistory(ticker, 'max').catch(() => {
      this.indexCache.set(ticker, {
        day: cached?.day ?? '',
        retryAt: Date.now() + INDEX_RETRY_MS,
        history: stale,
      });
      return stale;
    });
    this.indexCache.set(ticker, { day: today, retryAt: 0, history });
    return history;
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

    const history = await this.indexHistory(userId, index.ticker);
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
