import { describe, it, expect } from 'vitest';
import {
  BENCHMARKS,
  BENCHMARK_KEYS,
  DEFAULT_BENCHMARK,
  benchmarkOf,
  isBenchmarkKey,
} from './benchmark.js';

/**
 * The catalogue of reference indices, held to what the API and the card assume of it.
 *
 * None of this can check a price series, which lives at Yahoo and is measured against it
 * by hand (the dates are in the module's own comment). What it can check is that the
 * catalogue is internally coherent, because every entry is read three ways: the key is
 * stored in a reader's preferences, the ticker is fetched, and the label and the tracker
 * name are printed side by side as two different things.
 */
describe('the reference indices', () => {
  it('names both indices the maintainer asked for, and one euro-zone index', () => {
    // Spelled out rather than derived: a fourth entry is a fourth price series someone has
    // to answer for, so it reddens this line and gets argued for.
    expect([...BENCHMARK_KEYS]).toEqual(['world', 'sp500', 'eurostoxx50']);
    expect(BENCHMARKS.sp500.label).toBe('S&P 500');
  });

  it('files every entry under the key it carries', () => {
    for (const key of BENCHMARK_KEYS) expect(BENCHMARKS[key].key).toBe(key);
  });

  it('gives each entry a tracker of its own, listed in Paris', () => {
    const tickers = BENCHMARK_KEYS.map((key) => BENCHMARKS[key].ticker);
    expect(new Set(tickers).size).toBe(tickers.length);
    // `.PA` is Euronext Paris, which is what makes a euro share class reachable at all.
    // The one thing that keeps an exchange rate out of the comparison, since nothing in
    // Badlen converts money; the API refuses a series quoted in anything else outright.
    for (const ticker of tickers) expect(ticker.endsWith('.PA')).toBe(true);
  });

  it('says the index and the tracker as two different names', () => {
    // The whole point of carrying both: an ETF is not its index, and a card printing only
    // the index name over a fund's curve tells a reader comparing with their broker that
    // the difference they see is performance.
    for (const key of BENCHMARK_KEYS) {
      const index = BENCHMARKS[key];
      expect(index.proxy).not.toBe(index.label);
      expect(index.proxy).toMatch(/ETF/);
    }
  });

  it('answers the default for anything it cannot read as a key', () => {
    expect(benchmarkOf('sp500').ticker).toBe(BENCHMARKS.sp500.ticker);
    for (const nonsense of [undefined, null, '', 'nikkei', 42, {}, ['world']]) {
      expect(benchmarkOf(nonsense).key).toBe(DEFAULT_BENCHMARK);
    }
    expect(isBenchmarkKey('world')).toBe(true);
    expect(isBenchmarkKey('World')).toBe(false);
  });
});
