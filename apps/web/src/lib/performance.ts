/**
 * Types et helpers pour GET /analytics/performance.
 * Ces métriques décrivent le portefeuille investi (Actions & Fonds), pas le
 * patrimoine net global.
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
  fees: number;
}

export interface PerformanceDrawdown {
  current: number;
  max: number;
  series: { date: string; dd: number }[];
}

export interface PerformanceData {
  summary: PerformanceSummary;
  monthly: PerformanceMonthly[];
  annual: PerformanceAnnual[];
  drawdownPerf: PerformanceDrawdown;
  note: string;
}

/** Pourcentage à une décimale (virgule française), ou tiret si nul. */
export function perfPct(value: number | null | undefined): string {
  if (value == null) return '—';
  return `${value.toFixed(1).replace('.', ',')} %`;
}

/** Pourcentage signé (+/-) à une décimale, ou tiret si nul. */
export function perfPctSigned(value: number | null | undefined): string {
  if (value == null) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1).replace('.', ',')} %`;
}

/** Nombre à deux décimales (virgule française), ou tiret si nul. */
export function perfNum2(value: number | null | undefined): string {
  if (value == null) return '—';
  return value.toFixed(2).replace('.', ',');
}
