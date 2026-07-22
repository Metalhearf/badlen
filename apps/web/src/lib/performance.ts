/**
 * Types and helpers for GET /analytics/performance.
 * These metrics describe the invested portfolio (stocks and funds), not the
 * global net worth.
 */

export interface PerformanceSummary {
  totalValue: number | null;
  investedValue: number | null;
  contributionsNet: number | null;
  unrealizedGain: number | null;
  unrealizedGainPct: number | null;
  tri: number | null;
  ttwr: number | null;
  volatility: number | null;
  sharpe: number | null;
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
  perfPct: number;
  gainEur: number;
  contributions: number;
  apports: number;
  fees: number;
}

export interface PerformanceDrawdown {
  current: number;
  max: number;
  series: { date: string; dd: number }[];
}

export interface PerformanceBenchmarkPoint {
  date: string;
  index: number; // world index normalized to 100 at the common start
  portfolio: number; // portfolio TWR index normalized to 100 at the same start
}

export interface PerformanceBenchmark {
  label: string;
  series: PerformanceBenchmarkPoint[];
  indexReturnPct: number;
  portfolioReturnPct: number;
}

export interface PerformanceData {
  summary: PerformanceSummary;
  monthly: PerformanceMonthly[];
  monthlyNet: PerformanceMonthly[];
  annual: PerformanceAnnual[];
  drawdownPerf: PerformanceDrawdown;
  benchmark: PerformanceBenchmark | null;
  note: string;
}

/** Percentage with one decimal (French comma), or a dash if null. */
export function perfPct(value: number | null | undefined): string {
  if (value == null) return '—';
  return `${value.toFixed(1).replace('.', ',')} %`;
}

/** Signed percentage (+/-) with one decimal, or a dash if null. */
export function perfPctSigned(value: number | null | undefined): string {
  if (value == null) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1).replace('.', ',')} %`;
}

/** Number with two decimals (French comma), or a dash if null. */
export function perfNum2(value: number | null | undefined): string {
  if (value == null) return '—';
  return value.toFixed(2).replace('.', ',');
}
