import { Type } from 'class-transformer';
import { IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { says, saysLimit } from '../common/dto-message';
import type { SeriesGap, SeriesAssumption } from '../accounts/snapshot-pricing';
import { WEALTH_CATEGORIES, type WealthCategory } from '../accounts/snapshot-breakdown';

// Known net-worth categories, in display order. One list for the whole product
// (`WEALTH_CATEGORIES`), read here under the name this page's DTO already used: the
// drift chart of /evolution and the stacked wealth curve of the dashboard decompose
// the same stored points, and two lists would be two answers to one question.
export type AnalyticsCategory = WealthCategory;
export const ANALYTICS_CATEGORIES: readonly AnalyticsCategory[] = WEALTH_CATEGORIES;

// Cash side (liquidites) vs invested side (titres) of the net worth. Real estate,
// collectibles and the catch-all category sit on the invested/asset side so the
// stacked evolution fills to the net line: the two bands claim to be the whole of
// the gross wealth, so a category in neither is a hole between the stack and the
// line that nothing on the chart explains.
export const CASH_CATEGORIES: AnalyticsCategory[] = ['courant', 'livret'];
export const INVESTED_CATEGORIES: AnalyticsCategory[] = WEALTH_CATEGORIES.filter(
  (key) => !CASH_CATEGORIES.includes(key),
);

// Net worth thresholds we track (reached in the past, projected otherwise).
export const MILESTONE_THRESHOLDS = [
  1000, 10000, 50000, 100000, 250000, 500000, 750000, 1000000, 1500000, 2000000, 3000000,
] as const;

/** Query params for GET /analytics. rate is the annual growth rate in %. */
export class AnalyticsQueryDto {
  // Only used for milestone projection. Defaults to 5 in the service.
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
   * True when this point was taken while at least one line had no price, as the
   * point itself recorded that day. `seriesGap` says how many such points a curve
   * carries; this says which ones, because a sentence under a chart cannot point at
   * a day and the drawing has to.
   */
  incomplete: boolean;
}

export interface DriftPoint {
  date: string; // YYYY-MM-DD (month end)
  byCat: Partial<Record<AnalyticsCategory, number>>; // percentages 0-100
}

export interface DrawdownPoint {
  date: string; // YYYY-MM-DD (month end)
  dd: number; // percentage below running peak, <= 0
}

export interface Drawdown {
  current: number;
  max: number;
  series: DrawdownPoint[];
}

export interface Milestone {
  threshold: number;
  reached: string | null; // YYYY-MM
  projected: string | null; // YYYY-MM
}

export interface AnalyticsResponse {
  rate: number;
  categories: { key: AnalyticsCategory; label: string }[];
  series: SeriesPoint[];
  drift: DriftPoint[];
  drawdown: Drawdown;
  milestones: Milestone[];
  // Month-end points drawn here that were taken while a line had no price. Every
  // chart of the page rests on the same sampled points, so one gap describes them
  // all. Null when none of them is known to be incomplete.
  seriesGap: SeriesGap | null;
  // Drawn month ends rebuilt from price history on a line with no dated lot, hence
  // valued at the quantity held today. Null when the drawn history was really held.
  seriesAssumption: SeriesAssumption | null;
}

/** Query params for GET /analytics/performance. rate is the risk-free rate in %. */
export class PerformanceQueryDto {
  // Annual risk-free rate used by the Sharpe ratio. Defaults to 2 in the service.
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
}

interface PerformanceSummary {
  totalValue: number; // latest net worth
  investedValue: number; // latest titres (invested value)
  // The money that went into the book, from one of two sources, and never from both at
  // once: the dated buy/sell lots of the Trade table when they cover every invested line,
  // or, on a book that carries no lot at all, the cost basis the reader typed on each line
  // (the same quantity, to the date apart). Null in between, where the two would have to be
  // mixed: half a book from the lots and half from the forms describes neither.
  contributionsNet: number | null; // cumulative net investment contributions
  // Which of the two answered, so the page can say so beside the figure. Null exactly when
  // contributionsNet is. `costBasis` comes with dashes on tri/ttwr/volatility/sharpe below:
  // a rate over time needs the dates a stated amount does not carry, and two figures of
  // unlike provenance sitting side by side unannounced is the defect this names.
  contributionsSource: 'lots' | 'costBasis' | null;
  unrealizedGain: number | null; // investedValue - contributionsNet, exact on either source
  unrealizedGainPct: number | null; // gain / contributions * 100
  tri: number | null; // money-weighted IRR, annualized %, dated lots only
  ttwr: number | null; // time-weighted return, annualized %, dated lots only
  volatility: number | null; // stdev of monthly TWR * sqrt(12), %, dated lots only
  sharpe: number | null; // (annualized TWR - riskFree) / volatility, dated lots only
  // Sum of the hand-entered Holding.feesTotal of the invested lines: brokerage fees the
  // reader typed, in euros. The ongoing charges of a fund are NOT in here (they live as a
  // percentage on the Asset and only ever become euros in the forward projection of the
  // fees page), so this is a floor on what holding the book has cost, not the total.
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
  // Splitting the year between market gain and household savings needs the
  // contributions, so both are null when the lots do not cover the invested lines.
  gainEur: number | null; // equity market gain (change in invested value minus contributions)
  apports: number | null; // net-worth change not explained by equity gain (savings, crypto, ...)
}

export interface BenchmarkPoint {
  date: string; // YYYY-MM-DD (month end)
  index: number; // world index normalized to 100 at the common start
  portfolio: number; // portfolio TWR index normalized to 100 at the same start
}

export interface Benchmark {
  label: string; // human label for the index proxy (e.g. "MSCI World")
  series: BenchmarkPoint[]; // both curves start at 100 on the first shared month
  indexReturnPct: number; // total index return over the period, %
  portfolioReturnPct: number; // total portfolio TWR over the same period, %
}

/**
 * How much of the invested portfolio is backed by dated buy/sell lots.
 *
 * Nothing in the product writes a lot today: they arrive with a restored backup or
 * with the demo seed. A reader who typed their lines by hand therefore has none, and
 * every money-in figure computed from them would read as zero invested, which turns
 * the whole value of the portfolio into a gain. The block says what the figures rest
 * on so the page can state the absence instead of a number.
 *
 * `linesWithoutLots` at zero is what releases everything chronological: the monthly
 * returns, the volatility, the Sharpe, the IRR and the annual split. The money-in itself
 * has a second source on a book carrying no lot whatsoever, the typed cost basis (see
 * contributionsSource), so a total absence of lots answers a figure while a partial
 * coverage answers none.
 */
export interface LotCoverage {
  investedLines: number; // held lines in an invested account (PEA/AV/CTO)
  linesWithLots: number; // of those, the ones carrying at least one dated lot
  linesWithoutLots: number; // the rest: their money-in carries no date
}

export interface PerformanceResponse {
  summary: PerformanceSummary;
  // The chronological figures above are only produced when linesWithoutLots is 0.
  lotCoverage: LotCoverage;
  monthly: MonthlyPerfRow[];
  monthlyNet: MonthlyPerfRow[];
  annual: AnnualPerfRow[];
  drawdownPerf: Drawdown; // drawdown on the TWR performance index (excluding contributions)
  benchmark: Benchmark | null; // portfolio vs world-index comparison, null if the fetch fails
  note: string; // known approximation caveat
  // Month-end points whose valuation was missing a price. Every figure on the page
  // is chained from those points: an understated month reads as a loss and the next
  // month as the matching gain, which inflates the volatility and the drawdown.
  seriesGap: SeriesGap | null;
  // Drawn month ends valued at today's quantity for want of a dated lot. The return
  // figures are already withheld in that case (see lotCoverage); the euro net-worth
  // heatmap is not, and it is drawn over the whole reconstructed history.
  seriesAssumption: SeriesAssumption | null;
}
