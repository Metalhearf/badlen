import type { BenchmarkKey } from '@badlen/shared';
import { formatNumber, formatPct, formatPercent } from './format';
import type { SeriesGap } from '../components/PriceFreshness';
import type { SeriesAssumption } from '../components/SeriesAssumptionNote';
import type { LotCoverage } from '../components/LotCoverageNote';
/**
 * Types and helpers for GET /analytics/performance.
 * These metrics describe the invested portfolio (stocks and funds), not the
 * global net worth.
 */

interface PerformanceSummary {
  totalValue: number | null;
  investedValue: number | null;
  contributionsNet: number | null;
  /**
   * Which source answered `contributionsNet`, never both at once: the dated lots when they
   * cover every invested line, the cost basis typed on each line on a book that carries no
   * lot at all. The second is exact but undated, so `tri`, `ttwr`, `volatility` and
   * `sharpe` come back null with it, and the card has to say why the two halves differ.
   */
  contributionsSource: 'lots' | 'costBasis' | null;
  unrealizedGain: number | null;
  unrealizedGainPct: number | null;
  tri: number | null;
  ttwr: number | null;
  volatility: number | null;
  sharpe: number | null;
  /** The annual risk-free rate, in %, the `sharpe` above was measured against. */
  riskFreePct: number;
  feesTotal: number | null;
}

export interface PerformanceMonthly {
  year: number;
  values: (number | null)[];
  annual: number | null;
}

export interface PerformanceAnnual {
  year: number;
  start: number;
  end: number;
  perfPct: number | null;
  // Splitting a year between market gain and money paid in needs the dated lots.
  // Both are null when the lots do not cover every invested line.
  gainEur: number | null;
  apports: number | null;
}

interface PerformanceDrawdown {
  // Null where the running peak is not positive: no ratio, rather than a zero that
  // reads as sitting on the high.
  current: number | null;
  max: number | null;
  series: { date: string; dd: number | null }[];
}

interface PerformanceBenchmarkPoint {
  date: string;
  index: number; // reference index normalized to 100 at the common start
  portfolio: number; // portfolio TWR index normalized to 100 at the same start
}

export interface PerformanceBenchmark {
  key: BenchmarkKey;
  // The index, and the euro-quoted tracker whose closes were really read: two different
  // names, which is exactly why the card prints both.
  label: string;
  proxy: string;
  proxyTicker: string;
  // YYYY-MM the two curves are rebased to 100 on. Not always the reader's first invested
  // month: an index whose history starts later shortens the comparison.
  baseMonth: string;
  series: PerformanceBenchmarkPoint[];
  indexReturnPct: number;
  portfolioReturnPct: number;
}

export interface PerformanceData {
  summary: PerformanceSummary;
  // Which invested lines the money-in figures above describe, and how many of those
  // carry dated lots. The ones that need dates are null while linesWithoutLots is not
  // zero; the ones that need a price describe the quoted lines only, and
  // linesWithoutPrice says how many were left out of both value and cost.
  lotCoverage: LotCoverage;
  monthly: PerformanceMonthly[];
  monthlyNet: PerformanceMonthly[];
  annual: PerformanceAnnual[];
  drawdownPerf: PerformanceDrawdown;
  benchmark: PerformanceBenchmark | null;
  note: string;
  // Month-end points whose valuation was missing a price: every return on this
  // page is chained from them. Null when all of them were complete.
  seriesGap: SeriesGap | null;
  seriesAssumption: SeriesAssumption | null;
}

/** Percentage with one decimal, or a dash if null. */
export function perfPct(value: number | null | undefined): string {
  if (value == null) return '—';
  return formatPercent(value);
}

/** Signed percentage (+/-) with one decimal, or a dash if null. */
export function perfPctSigned(value: number | null | undefined): string {
  if (value == null) return '—';
  return formatPct(value);
}

/** Number with two decimals, or a dash if null. */
export function perfNum2(value: number | null | undefined): string {
  if (value == null) return '—';
  return formatNumber(value, { decimals: 2 });
}
