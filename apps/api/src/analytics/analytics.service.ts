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

// Crypto has dated lots too, but its value sits in its own category, not in `invested`.
const PERF_NOTE: Record<Locale, string> = {
  fr: 'Performance du portefeuille investi (Actions & fonds : PEA, assurance-vie et CTO, lots datés réels). La crypto est exclue de ce calcul (catégorie distincte).',
  en: 'Performance of the invested portfolio (Stocks & Funds: PEA, life insurance and securities account, real dated lots). Crypto is excluded from this calculation (separate category).',
};

interface SnapshotRow {
  date: Date;
  net: { toString(): string };
  // Positive; not selected by performance().
  liabilities?: { toString(): string } | null;
  breakdown: unknown;
}

/** The preferences blob is written by other builds and by hand: anything may come back. */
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

  // Optional so unit tests need only a fake Prisma; without it there is no benchmark.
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

    // Read from the account, not a query parameter, so the ladder has one author.
    const customMilestone = await this.readCustomMilestone(userId);

    const monthly = lastPerMonth(snapshots);

    // A category only ever in the red has no band to draw.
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
        // Names the gap between the stacked assets and the net line.
        dettes: round2(Math.abs(Number(s.liabilities?.toString() ?? 0))),
        // Understated for good, so drawn apart rather than as a fall.
        incomplete: isIncomplete(s.breakdown),
      });

      // Shares of gross assets; a category in the red is a debt, out of both.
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
      // Every chart here spans the reconstruction, which assumes today's quantity on undated lines.
      seriesAssumption: assumptionOfMonths(monthly),
    };
  }

  /** The reader's own rung, as a Decimal; anything unreadable is no rung rather than an error. */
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

  // IRR, TWR, volatility, Sharpe, heatmaps, annual table and drawdown; PERF_NOTE says over which accounts.
  async performance(
    userId: string,
    riskFreePct?: number,
    locale: Locale = 'fr',
    benchmarkKey?: string,
  ): Promise<PerformanceResponse> {
    const rf =
      riskFreePct === undefined || Number.isNaN(riskFreePct) ? DEFAULT_RISK_FREE_PCT : riskFreePct;

    const { snapshots, trades, heldAssets, prices } = await this.readPerfSources(userId);
    // For the fees alone, keyed by line: an ETF held on two accounts has two fee histories.
    const books = lotBooks(trades);
    const investedLines = investedLinesOf(heldAssets);
    // Only lines whose value is counted: a cost against an unquoted line's zero is a fake loss.
    const invested = investedLines.filter((h) => bringsItsCost(h, prices.has(h.assetId)));
    // Counted so the page states the reserve instead of passing a partial gain for a whole.
    const linesWithoutPrice = investedLines.length - invested.length;
    const feesTotal = feesPaidOn(investedLines, books);

    const lotCoverage = coverageOf(invested, trades, linesWithoutPrice);
    const flowsKnown = invested.length > 0 && lotCoverage.linesWithoutLots === 0;

    const flows = datedFlows(flowsKnown ? trades : [], new Set(invested.map((h) => h.assetId)));
    const { total: lotContributions } = flows;

    const statedContributions = statedContributionsOf(invested, lotCoverage.linesWithLots);

    // Named on the card: a cost basis carries no dates, so the returns stay blank on that path.
    const contributionsSource: 'lots' | 'costBasis' | null = flowsKnown
      ? 'lots'
      : statedContributions !== null
        ? 'costBasis'
        : null;
    const contributionsNet: number | null = flowsKnown ? lotContributions : statedContributions;

    // The invested bucket only, the scope of the contributions, so flows and value match.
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
    // `investedValue` includes idle cash that no purchase flow offsets, so it reads as gain:
    // this page assumes envelopes are fully invested, and the screen says so.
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

    // Last, so the chosen index cannot reach any figure above.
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
        // The rate the Sharpe used, so its tile names the real figure.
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
      // Only month ends are chained, so an outage on the last day costs two months of return.
      seriesGap: gapOfMonths(monthlySnaps),
      // The returns need dated lots throughout; the euro heatmap spans the reconstruction.
      seriesAssumption: assumptionOfMonths(monthlySnaps),
    };
  }

  /** The four reads the performance page is computed from. */
  private async readPerfSources(userId: string): Promise<PerfSources> {
    const snapshots: SnapshotRow[] = await this.prisma.netWorthSnapshot.findMany({
      where: { userId },
      orderBy: { date: 'asc' },
      select: { date: true, net: true, breakdown: true },
    });

    const trades: LotRow[] = await readLots(this.prisma, {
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

    // A fully sold line has no Holding, so its buys never outweigh a value that is gone.
    const heldAssets = await this.prisma.holding.findMany({
      where: { account: { userId } },
      select: {
        accountId: true,
        assetId: true,
        // The money-in when no lot exists at all (`statedContributionsOf`).
        costBasis: true,
        feesTotal: true,
        worthlessAt: true,
        account: { select: { type: true } },
      },
    });
    // Which lines weigh their real value, by the same reading the valuation uses.
    const prices = await latestPriceMap(this.prisma, userId);
    return { snapshots, trades, heldAssets, prices };
  }

  /**
   * The reader's reference index, from their preferences; `requested` overrides it for one
   * answer, so a page that just changed it need not wait on its own write.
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
   * The portfolio TWR index against a euro tracker over the same month ends, both rebased
   * to 100 on the first month they share (`baseMonth`). Any failure yields null.
   */
  private async buildBenchmark(
    userId: string,
    requested: string | undefined,
    months: { date: Date; monthKey: string }[],
    returns: (number | null)[],
    firstContribIdx: number,
  ): Promise<Benchmark | null> {
    if (!this.etfPrice || firstContribIdx < 0) return null;

    const index = await this.readBenchmark(userId, requested);

    const history = await this.indexHistory(userId, index.ticker);
    if (!history || history.points.length === 0) return null;
    // A dollar series would pass an exchange rate off as a performance gap.
    if (!history.currency || !isValuationCurrency(history.currency)) return null;

    // Last close per YYYY-MM; a non-positive close is a broken quote, never a divisor.
    const closeByMonth = new Map<string, Decimal>();
    for (const p of history.points) {
      const close = new Decimal(p.close);
      if (close.isFinite() && close.gt(0)) closeByMonth.set(p.date.slice(0, 7), close);
    }

    const era = months.slice(firstContribIdx);
    // An index younger than the first purchase shortens the comparison rather than shifting it.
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
    // The index is in Decimal; the portfolio compounds returns computed in doubles.
    let portfolioIndex = 100;
    let indexValue = new Decimal(100);
    for (const [k, m] of era.entries()) {
      if (k < startK) continue;
      const globalIdx = firstContribIdx + k;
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
  trades: LotRow[];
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
 * The brokerage paid on every invested line, priced or not: the fees on its dated lots, else
 * the typed amount. Ongoing charges are not paid euros; FeesService projects them.
 */
function feesPaidOn(lines: PerfHolding[], books: Map<string, LotBook>): number {
  return lines.reduce((s, h) => {
    const fees = heldFees(h, books);
    return fees === null ? s : s + fees.toNumber();
  }, 0);
}

/** A line with no lot would book every euro deposited as a gain, so returns need them all. */
function coverageOf(
  invested: PerfHolding[],
  trades: LotRow[],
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
 * The money-in from typed cost bases (undated but exact), only when no line has a lot and
 * every line has an amount: a missing one would understate the total.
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
  // The year compounds the unrounded returns, not the two-decimal cells.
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

// Month-over-month change of the whole net worth in euros: a percentage on a small early base misleads.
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

/** Over the sampled month ends only: what every chart draws and every return chains. */
function gapOfMonths(rows: SnapshotRow[]): SeriesGap | null {
  return seriesGapOf(rows.map((r) => ({ date: ymd(r.date), breakdown: r.breakdown })));
}

/** The assumed quantities behind the same sampled points. */
function assumptionOfMonths(rows: SnapshotRow[]): SeriesAssumption | null {
  return seriesAssumptionOf(rows.map((r) => ({ date: ymd(r.date), breakdown: r.breakdown })));
}

// As numbers: this page's figures are chart coordinates and ratios, not amounts paid from.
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
 * Percentage below the running peak of the net series (dd <= 0). Null while the peak is not
 * positive: zero would read "at your high", a negative peak would flip the sign.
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

/** The default rungs with the reader's own slid in; one equal to a default takes it over. */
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
  // Converted once, not per rung: a daily history is thousands of points.
  const history = snapshots.map((s) => ({ date: s.date, net: new Decimal(s.net.toString()) }));
  const last = history[history.length - 1];
  const latestNet = last?.net ?? new Decimal(0);
  const latestDate = last?.date ?? new Date();

  return ladder(custom).map((rung) => {
    // The wire carries numbers; comparisons stay in Decimal.
    const shape = { threshold: rung.amount.toNumber(), share: rung.share, custom: rung.custom };
    const first = history.find((s) => s.net.gte(rung.amount));
    if (first) {
      return { ...shape, reached: monthKey(first.date), projected: null };
    }
    const months = monthsToReach(latestNet, rung.amount, rate);
    const projected = months === null ? null : monthKey(addMonthsUtc(latestDate, months));
    return { ...shape, reached: null, projected };
  });
}

/** Past this, no date: a near-zero rate would overflow `Date.UTC` and fail the route. */
const PROJECTION_MONTHS_MAX = 12_000;

/**
 * The months from today's net worth to a rung at a constant annual rate, rounded up to the
 * first month at or above it (nearest would date it a month early half the time). Null for
 * a net at or below zero, a non-positive rate, or past `PROJECTION_MONTHS_MAX`.
 *
 * In Decimal, where `ln` keeps the digits deciding the month; the six-decimal rounding
 * keeps a logarithm one ulp over an integer from costing a whole month.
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

// Drawdown on the TWR index: 100 compounded by each monthly return, null months carried.
function computePerfDrawdown(months: { date: Date }[], returns: (number | null)[]): Drawdown {
  const points: DrawdownPoint[] = [];
  let index = 100;
  let peak = 100;
  months.forEach((m, i) => {
    const r = returns[i];
    if (r !== null && i > 0) index *= 1 + r;
    if (index > peak) peak = index;
    // The peak is always positive here, so dd is never null.
    points.push({ date: ymd(m.date), dd: round2((index / peak - 1) * 100) });
  });
  return summarizeDrawdown(points);
}

function addMonthsUtc(date: Date, months: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
}
