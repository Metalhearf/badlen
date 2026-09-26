/**
 * The reference indices /performance can draw the reader's portfolio against.
 *
 * Every one is read through a euro-quoted Paris-listed tracker rather than through the
 * index itself. Nothing in Badlen converts money (see the API's `VALUATION_CURRENCY`), so
 * the S&P 500 read in dollars would put an exchange rate inside a performance figure and
 * call the result a gap in returns.
 *
 * Every tracker named here is accumulating: its price carries the reinvested dividends,
 * which is what makes it comparable to a portfolio index chained from total returns. A
 * distributing share class drifts below its own index by the whole dividend yield, which
 * is why `500.PA` is here and `SP5.PA` is not, and why the CAC 40 trackers are absent.
 *
 * The series do not all start on the same month, so a comparison is rebased on the first
 * month the portfolio era and the chosen series share; `Benchmark.baseMonth` states it so
 * a shorter window is read rather than guessed.
 *
 * Three and not a dozen: each entry is a price series someone has to keep answering for.
 * The labels are index names and need no translation; that a tracker is read and not the
 * index is said with the card, next to the figure it qualifies.
 */
export const BENCHMARK_KEYS = ['world', 'sp500', 'eurostoxx50'] as const;

export type BenchmarkKey = (typeof BENCHMARK_KEYS)[number];

/** What a reader who never chose is compared to, and the fallback for an unknown key. */
export const DEFAULT_BENCHMARK: BenchmarkKey = 'world';

export interface BenchmarkIndex {
  key: BenchmarkKey;
  /** The index, named the way a reader would say it. */
  label: string;
  /** Yahoo symbol of the tracker whose closes are actually read. */
  ticker: string;
  /** That tracker's full name, so what is read can be named on screen. */
  proxy: string;
}

export const BENCHMARKS: Record<BenchmarkKey, BenchmarkIndex> = {
  world: {
    key: 'world',
    label: 'MSCI World',
    ticker: 'CW8.PA',
    proxy: 'Amundi MSCI World Swap UCITS ETF EUR Acc',
  },
  sp500: {
    key: 'sp500',
    label: 'S&P 500',
    ticker: '500.PA',
    proxy: 'Amundi S&P 500 Swap UCITS ETF EUR Acc',
  },
  eurostoxx50: {
    key: 'eurostoxx50',
    label: 'EURO STOXX 50',
    ticker: 'C50.PA',
    proxy: 'Amundi Core EURO STOXX 50 UCITS ETF EUR Acc',
  },
};

export function isBenchmarkKey(value: unknown): value is BenchmarkKey {
  return typeof value === 'string' && (BENCHMARK_KEYS as readonly string[]).includes(value);
}

/**
 * The index a stored or requested key names, or the default one. Tolerant on purpose: the
 * preferences column is JSON written by builds this one knows nothing about, and a key it
 * cannot read must leave the reader with a comparison rather than an error.
 */
export function benchmarkOf(key: unknown): BenchmarkIndex {
  return BENCHMARKS[isBenchmarkKey(key) ? key : DEFAULT_BENCHMARK];
}
