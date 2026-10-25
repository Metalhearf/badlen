/**
 * The reference indices /performance can draw the reader's portfolio against.
 *
 * Each is read through a euro-quoted Paris-listed tracker: nothing converts money, and the
 * S&P 500 in dollars would put an exchange rate inside a return. Every tracker is
 * accumulating, comparable to a total-return portfolio index; a distributing class drifts
 * by its dividend yield, hence `500.PA` and not `SP5.PA`, and no CAC 40.
 *
 * Series start on different months, so the comparison is rebased on the first shared one
 * (`Benchmark.baseMonth`).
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
 * The index a key names, or the default one: the preferences JSON may come from any
 * build, and an unknown key must still give a comparison.
 */
export function benchmarkOf(key: unknown): BenchmarkIndex {
  return BENCHMARKS[isBenchmarkKey(key) ? key : DEFAULT_BENCHMARK];
}
