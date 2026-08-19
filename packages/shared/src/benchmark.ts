/**
 * The reference indices /performance can draw the reader's portfolio against.
 *
 * Three of them, and every one is read through a euro-quoted Paris-listed tracker rather
 * than through the index itself. That is the whole reason this catalogue exists in one
 * place: the portfolio is valued in euros, so an index quoted in anything else is not
 * comparable to it. Nothing in Badlen converts money (see the API's `VALUATION_CURRENCY`),
 * so the S&P 500 read in dollars would put an exchange rate inside a performance figure
 * and call the result a gap in returns. Several points a year of it, in whichever
 * direction the euro moved. Taking a euro share class of a tracker instead is the same
 * move the world index already made, and it leaves no rate anywhere in the arithmetic.
 *
 * Every tracker named here is **accumulating**: its price carries the reinvested
 * dividends, which is what makes it comparable to a portfolio index chained from total
 * returns. A distributing share class pays them out instead, so its price series drifts
 * below its own index by the whole dividend yield — about 1.3 points a year on the S&P 500
 * and over 3 on the eurozone. That is why `500.PA` is here and its distributing twin
 * `SP5.PA` is not, and why the CAC 40 trackers (`CAC.PA`, distributing) are absent.
 *
 * The depth of each series was measured against the source on 2026-08-19, monthly closes,
 * no month missing between the first and the last:
 *
 *   CW8.PA   from 2009-07   206 months
 *   500.PA   from 2010-07   194 months
 *   C50.PA   from 2008-10   215 months
 *
 * So the S&P 500 is the one that can start later than the world index, by a year, and
 * only for a portfolio whose first purchase predates July 2010. The comparison is rebased
 * on the first month the portfolio era and the chosen series share, which is what keeps
 * the two curves comparable; `Benchmark.baseMonth` states that month so a shorter window
 * is read rather than guessed.
 *
 * Three and not a dozen: each entry is a price series someone has to keep answering for,
 * and a reader comparing themselves to nine indices at once is choosing a mood rather than
 * a reference. The world for a diversified book, the S&P 500 because it is the number the
 * press quotes, the EURO STOXX 50 because a French reader's own currency zone is the one
 * comparison with no exchange rate in it at all.
 *
 * The labels are index names, so they are the same sentence in both languages and need no
 * translation. What does need saying in the reader's language is that a tracker is being
 * read and not the index; that sentence lives with the card, next to the figure it
 * qualifies.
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
 * The index a stored or requested key names, or the default one.
 *
 * Tolerant on purpose, and in both directions: the preferences column is JSON written by
 * builds this one knows nothing about, and a key it cannot read must leave the reader
 * with a comparison rather than with an error. The same tolerance answers the query
 * parameter, which the API validates before it ever gets here.
 */
export function benchmarkOf(key: unknown): BenchmarkIndex {
  return BENCHMARKS[isBenchmarkKey(key) ? key : DEFAULT_BENCHMARK];
}
