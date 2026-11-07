import { Type } from 'class-transformer';
import { IsIn, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { BENCHMARK_KEYS, type BenchmarkKey } from '@badlen/shared';
import { says, saysLimit } from '../common/dto-message';
import type { SeriesGap, SeriesAssumption } from '../accounts/snapshot-pricing';
import { WEALTH_CATEGORIES, type WealthCategory } from '../accounts/snapshot-breakdown';

// Real estate, collectibles and the catch-all sit on the invested side so the two bands
// of the stacked evolution fill to the net line.
export const CASH_CATEGORIES: WealthCategory[] = ['courant', 'livret'];
export const INVESTED_CATEGORIES: WealthCategory[] = WEALTH_CATEGORIES.filter(
  (key) => !CASH_CATEGORIES.includes(key),
);

/**
 * One rung of the default ladder: the net worth it stands at, and what share of French
 * households sit below it. `share` is null for a rung read off nothing but itself.
 */
export interface MilestoneStep {
  readonly threshold: number;
  readonly share: number | null;
}

/**
 * The default net-worth milestones: deciles of net wealth of households in ordinary
 * housing, Insee "Histoire de vie et Patrimoine", France excluding Mayotte
 * (https://www.insee.fr/fr/statistiques/2388851). `share` is the proportion of
 * households below the figure. The million closes the ladder with no share.
 *
 * The screen says the figures are per household against a per-reader net worth, and
 * mostly the main home, so a renter is composed differently rather than behind.
 */
export const MILESTONE_STEPS: readonly MilestoneStep[] = [
  { threshold: 4600, share: 10 },
  { threshold: 13200, share: 20 },
  { threshold: 34100, share: 30 },
  { threshold: 77900, share: 40 },
  { threshold: 148100, share: 50 },
  { threshold: 224200, share: 60 },
  { threshold: 317400, share: 70 },
  { threshold: 457900, share: 80 },
  { threshold: 750400, share: 90 },
  { threshold: 1000000, share: null },
];

/** Query params for GET /analytics. rate is the annual growth rate in %. */
export class AnalyticsQueryDto {
  // Milestone projection only; defaults to DEFAULT_GROWTH_RATE_PCT, as the page does.
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, says('analytics.rateNotNumber'))
  @Min(-100, saysLimit('analytics.rateTooSmall'))
  @Max(1000, saysLimit('analytics.rateTooLarge'))
  rate?: number;

  // Language for the labels the service composes (category names).
  @IsOptional()
  @IsString(says('analytics.langNotText'))
  lang?: string;
}

export interface SeriesPoint {
  date: string; // YYYY-MM-DD (month end)
  total: number; // net worth: the stacked assets minus `dettes`
  titres: number;
  liquidites: number;
  dettes: number; // outstanding debts, positive; 0 when there is none
  /**
   * True when this point recorded at least one unpriced line. `seriesGap` counts them;
   * this says which, for the drawing.
   */
  incomplete: boolean;
}

export interface DriftPoint {
  date: string; // YYYY-MM-DD (month end)
  byCat: Partial<Record<WealthCategory, number>>; // percentages 0-100
}

export interface DrawdownPoint {
  date: string; // YYYY-MM-DD (month end)
  // Percentage below the running peak, <= 0. Null while there is no positive peak to
  // divide by; zero would read as "at your best".
  dd: number | null;
}

export interface Drawdown {
  // Both null when no point of the series carries a ratio.
  current: number | null;
  max: number | null;
  series: DrawdownPoint[];
}

export interface Milestone {
  threshold: number;
  reached: string | null; // YYYY-MM
  projected: string | null; // YYYY-MM
  // Share of French households below this figure, or null on the million and on the
  // reader's own rung.
  share: number | null;
  // The reader's own rung; one landing on a default rung takes it over.
  custom: boolean;
}

export interface AnalyticsResponse {
  rate: number;
  categories: { key: WealthCategory; label: string }[];
  series: SeriesPoint[];
  drift: DriftPoint[];
  drawdown: Drawdown;
  milestones: Milestone[];
  // Month-end points taken while a line had no price; null when none is known.
  seriesGap: SeriesGap | null;
  // Month ends valued at today's quantity for want of a dated lot; null when really held.
  seriesAssumption: SeriesAssumption | null;
}

/** Query params for GET /analytics/performance. rate is the risk-free rate in %. */
export class PerformanceQueryDto {
  // Annual risk-free rate for the Sharpe ratio; defaults to DEFAULT_RISK_FREE_PCT.
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, says('analytics.rateNotNumber'))
  @Min(-100, saysLimit('analytics.rateTooSmall'))
  @Max(1000, saysLimit('analytics.rateTooLarge'))
  rate?: number;

  // UI language, so the caveat note is returned localized.
  @IsOptional()
  @IsString(says('analytics.langNotText'))
  lang?: string;

  /**
   * The reference index to compare against. Stored in the preferences; this lets the page
   * that just changed it ask without waiting on its own write.
   */
  @IsOptional()
  @IsIn(BENCHMARK_KEYS as readonly string[], saysLimit('preferences.benchmarkUnknown'))
  benchmark?: string;
}

interface PerformanceSummary {
  totalValue: number; // latest net worth
  investedValue: number; // latest titres (invested value)
  // From the dated lots when they cover every invested line, or from the typed cost basis
  // on a book with no lot at all. Null in between: half from each describes neither.
  contributionsNet: number | null; // cumulative net investment contributions
  // Which of the two answered. `costBasis` leaves tri/ttwr/volatility/sharpe null: a rate
  // over time needs dates a stated amount does not carry.
  contributionsSource: 'lots' | 'costBasis' | null;
  unrealizedGain: number | null; // investedValue - contributionsNet, exact on either source
  unrealizedGainPct: number | null; // gain / contributions * 100
  tri: number | null; // money-weighted IRR, annualized %, dated lots only
  ttwr: number | null; // time-weighted return, annualized %, dated lots only
  volatility: number | null; // stdev of monthly TWR * sqrt(12), %, dated lots only
  sharpe: number | null; // (annualized TWR - riskFree) / volatility, dated lots only
  // The rate the Sharpe above used, so the tooltip can name it.
  riskFreePct: number;
  // Brokerage paid on the invested lines (lot fees, else the typed total). Ongoing charges
  // are not in it, so this is a floor on what holding the book cost.
  feesTotal: number;
}

export interface MonthlyPerfRow {
  year: number;
  values: (number | null)[]; // 12 monthly TWR %, Jan..Dec, null where no data
  annual: number | null; // compounded TWR for the year, %
}

export interface AnnualPerfRow {
  year: number;
  start: number; // net worth at the year start (prior Dec close if available)
  end: number; // net worth at the year end
  perfPct: number | null; // organic equity gain / starting net worth * 100
  // Null when the lots do not cover the invested lines: the split needs contributions.
  gainEur: number | null; // equity market gain (change in invested value minus contributions)
  apports: number | null; // net-worth change not explained by equity gain (savings, crypto, ...)
}

export interface BenchmarkPoint {
  date: string; // YYYY-MM-DD (month end)
  index: number; // reference index normalized to 100 at the common start
  portfolio: number; // portfolio TWR index normalized to 100 at the same start
}

/**
 * The comparison block of /performance: the reader's return and a reference index over
 * the same months, both rebased to 100. It names the tracker whose closes were read,
 * which is not the index itself (`BENCHMARKS` in the shared package).
 */
export interface Benchmark {
  key: BenchmarkKey; // which reference this is, as the reader's preference names it
  label: string; // the index, e.g. "MSCI World"
  proxy: string; // the euro-quoted tracker actually read, by name
  proxyTicker: string; // and by symbol, e.g. "CW8.PA"
  baseMonth: string; // YYYY-MM both curves are rebased to 100 on
  series: BenchmarkPoint[]; // both curves start at 100 on the first shared month
  indexReturnPct: number; // total index return over the period, %
  portfolioReturnPct: number; // total portfolio TWR over the same period, %
}

/**
 * Which invested lines the money-in figures describe, and how many are backed by dated
 * lots: without lots, money-in reads as zero and the whole value as gain, so the page
 * states the absence.
 *
 * `linesWithoutLots` at zero releases the chronological figures (monthly returns,
 * volatility, Sharpe, IRR, annual split). An unquoted line is left out of value and cost
 * alike (`accounts/counted-cost.ts`), counted in `linesWithoutPrice`.
 */
export interface LotCoverage {
  investedLines: number; // held lines of an invested account (PEA/AV/CTO) these figures cover
  linesWithLots: number; // of those, the ones carrying at least one dated lot
  linesWithoutLots: number; // the rest: their money-in carries no date
  linesWithoutPrice: number; // held lines left out of both value and cost: nothing quotes them
}

export interface PerformanceResponse {
  summary: PerformanceSummary;
  // The chronological figures above are only produced when linesWithoutLots is 0.
  lotCoverage: LotCoverage;
  monthly: MonthlyPerfRow[];
  monthlyNet: MonthlyPerfRow[];
  annual: AnnualPerfRow[];
  drawdownPerf: Drawdown; // drawdown on the TWR performance index (excluding contributions)
  // Null when the comparison cannot be made honestly: no source, a refusal, an empty
  // history, another currency, or fewer than two shared months.
  benchmark: Benchmark | null;
  note: string; // known approximation caveat
  // An understated month reads as a loss and the next as the matching gain, inflating
  // volatility and drawdown.
  seriesGap: SeriesGap | null;
  // The return figures are already withheld then (lotCoverage); the euro heatmap is not.
  seriesAssumption: SeriesAssumption | null;
}
