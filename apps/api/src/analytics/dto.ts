import { Type } from 'class-transformer';
import { IsIn, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { BENCHMARK_KEYS, type BenchmarkKey } from '@badlen/shared';
import { says, saysLimit } from '../common/dto-message';
import type { SeriesGap, SeriesAssumption } from '../accounts/snapshot-pricing';
import { WEALTH_CATEGORIES, type WealthCategory } from '../accounts/snapshot-breakdown';

// Cash side (liquidites) vs invested side (titres) of the net worth. Real estate,
// collectibles and the catch-all category sit on the invested/asset side so the
// stacked evolution fills to the net line: the two bands claim to be the whole of
// the gross wealth, so a category in neither is a hole between the stack and the
// line that nothing on the chart explains.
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
 * The default net-worth milestones, taken from the distribution of French household
 * wealth rather than invented as round numbers.
 *
 * The nine figures with a share are the deciles of *net* wealth (debts deducted) of
 * households living in ordinary housing, from Insee's "Histoire de vie et Patrimoine"
 * survey run over 2023-2024 and published for the situation at the start of 2024, whose
 * scope is France excluding Mayotte. D5, the median, is 148 100 euros. The share is the
 * proportion of households below the figure, and it is what makes a rung say something:
 * crossing 148 100 euros is passing half the country, where crossing 150 000 euros is
 * passing a round number.
 * Source: https://www.insee.fr/fr/statistiques/2388851
 *
 * The million closes the ladder with no share. It is not a decile of anything; it is the
 * figure a reader carries in their head whether or not they will ever hold it, and the
 * ninth decile above already says what the top of the distribution looks like.
 *
 * The ladder stops there rather than climbing to 1.5, 2 and 3 million. With those rungs a
 * reader worth 8 200 euros is shown eight dates between 2063 and 2110 and one within
 * reach: every rung past the ninth decile answers someone who does not need answering,
 * while the low end, where nearly everyone starts, has three rungs for its whole range.
 *
 * Two things this ladder is not, and the screen says both rather than leaving a reader to
 * find out. The figures are per *household*, one or several people, against a net worth
 * this application keeps per reader. And a French household's net wealth is mostly its
 * main home, so a reader who rents is not behind, they are composed differently.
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
  // Only used for milestone projection. The service falls back to
  // DEFAULT_GROWTH_RATE_PCT, which the projections page opens on too.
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
  byCat: Partial<Record<WealthCategory, number>>; // percentages 0-100
}

export interface DrawdownPoint {
  date: string; // YYYY-MM-DD (month end)
  // Percentage below the running peak, <= 0. Null while there is no peak to be below:
  // a drawdown is a ratio, and a reader whose net worth is still under water has no
  // positive high to divide by. A zero there would read as "at your best".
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
  // Share of French households below this figure, or null on a rung that stands for
  // nothing but itself: the million, and the one the reader set.
  share: number | null;
  // The rung the reader set for themselves, which the ladder marks as theirs. A figure
  // that lands exactly on a default rung takes it over rather than doubling it.
  custom: boolean;
}

export interface AnalyticsResponse {
  rate: number;
  categories: { key: WealthCategory; label: string }[];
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
  // Annual risk-free rate used by the Sharpe ratio. The service falls back to
  // DEFAULT_RISK_FREE_PCT and returns whichever rate it used in the summary.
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
   * Which reference index the comparison block is drawn against.
   *
   * A reader's choice is stored with their other preferences and the service reads it
   * there, so this parameter is not how the choice is made: it is how the page that just
   * changed it asks for the matching answer without waiting on its own write. The two
   * cannot disagree for long, and the stored value is the one that survives a reload.
   *
   * Unlike the milestone of /projections, which is deliberately not a query parameter,
   * there is nothing here for a caller to invent: the list is closed, every entry is a
   * public price series, and no figure of the reader's own portfolio depends on which one
   * is named.
   */
  @IsOptional()
  @IsIn(BENCHMARK_KEYS as readonly string[], saysLimit('preferences.benchmarkUnknown'))
  benchmark?: string;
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
  // The annual risk-free rate the Sharpe above was measured against, in %: either the
  // caller's `?rate=` or DEFAULT_RISK_FREE_PCT. Returned rather than assumed, because the
  // tile's tooltip has to name the rate that was actually used.
  riskFreePct: number;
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
  index: number; // reference index normalized to 100 at the common start
  portfolio: number; // portfolio TWR index normalized to 100 at the same start
}

/**
 * The comparison block of /performance: the reader's own return and a reference index
 * over the same months, both rebased to 100 so the two curves start together.
 *
 * The answer names its own index rather than leaving the caller to remember what it
 * asked for, and it names the tracker whose closes were really read: the label is an
 * index, the series is an exchange-traded fund replicating it, and the two are not the
 * same number. `BENCHMARKS` in the shared package holds the pairing and why.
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
 * What the money-in figures of this page rest on: which of the reader's invested lines
 * they describe, and how much of that is backed by dated buy/sell lots.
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
 *
 * The three counts below describe the lines the figures cover, which is not every line
 * held: a line nothing quotes weighs zero in the invested value, so its cost is left out
 * with its value (`accounts/counted-cost.ts`) and `linesWithoutPrice` says how many were.
 * At zero, the page's figures cover the whole invested book; above it, the reader is told
 * so -- and with every line unpriced there is nothing left to count and the money-in is
 * a dash, for the reason the tile has to name rather than the curve's.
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
  // The portfolio against the reference index the reader chose. Null when the comparison
  // cannot be made honestly: no price source wired, a source that refused, an empty
  // history, a series quoted in another currency, or fewer than two shared months.
  benchmark: Benchmark | null;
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
