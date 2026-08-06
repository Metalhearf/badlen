// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VOLATILITY_PCT,
  REAL_RETURN,
  SCENARIOS,
  calibrate,
  drawMarkets,
  orderingPair,
  simulate,
} from './monteCarlo';

const CAPITAL = 220_000;
const RATES = [3, 3.5, 4, 4.5, 5, 5.5];
const markets = drawMarkets(30, DEFAULT_VOLATILITY_PCT);

describe('the market histories', () => {
  /**
   * The property the whole page rests on. A reader who reloads has to see the picture
   * they saw a minute ago, otherwise nothing they read on it can be compared with
   * anything, and a rate that looks worse might only have been drawn worse.
   */
  it('are the same on every draw', () => {
    expect(drawMarkets(30, DEFAULT_VOLATILITY_PCT).factors).toEqual(markets.factors);
  });

  it('hold one strictly positive factor per scenario per year', () => {
    expect(markets.factors).toHaveLength(30 * SCENARIOS);
    expect(markets.factors.every((f) => f > 0)).toBe(true);
  });

  /** Lognormal around ln(1 + 5 %): the median year compounds at the course figure. */
  it('compound at the return the course names, in the median', () => {
    const sorted = markets.factors.slice().sort();
    const median = sorted[Math.floor(sorted.length / 2)]!;
    expect(median - 1).toBeGreaterThan(REAL_RETURN - 0.01);
    expect(median - 1).toBeLessThan(REAL_RETURN + 0.01);
    // Nothing ever loses more than everything, which a normal return would allow.
    expect(sorted[0]!).toBeGreaterThan(0);
  });

  it('widen with the volatility, and with nothing else', () => {
    const calm = drawMarkets(30, 5).factors;
    const wild = drawMarkets(30, 25).factors;
    // Reduced rather than spread into Math.max: a hundred and fifty thousand
    // arguments overflow the call stack.
    const spread = (f: Float64Array) =>
      f.reduce((hi, v) => Math.max(hi, v), 0) - f.reduce((lo, v) => Math.min(lo, v), Infinity);
    expect(spread(wild)).toBeGreaterThan(spread(calm));
    expect(drawMarkets(30, 15).factors).toEqual(markets.factors);
  });

  it('survives a horizon of zero', () => {
    expect(drawMarkets(0, 15).factors).toHaveLength(0);
  });
});

describe('the fan of scenarios', () => {
  const run = simulate(markets, CAPITAL, 4);

  it('starts every scenario at the reader own capital', () => {
    expect(run.band).toHaveLength(31);
    expect(run.band[0]).toMatchObject({
      year: 0,
      median: CAPITAL,
      outer: [CAPITAL, CAPITAL],
      inner: [CAPITAL, CAPITAL],
      ruined: 0,
    });
  });

  it('withdraws the stated percentage of the starting capital', () => {
    expect(run.withdrawal).toBe(8800);
    expect(simulate(markets, CAPITAL, 3).withdrawal).toBe(6600);
  });

  /** A band that crossed itself would say the opposite of what its legend claims. */
  it('nests its bands, and never draws a negative capital', () => {
    for (const point of run.band) {
      expect(point.outer[0]).toBeLessThanOrEqual(point.inner[0]);
      expect(point.inner[0]).toBeLessThanOrEqual(point.median);
      expect(point.median).toBeLessThanOrEqual(point.inner[1]);
      expect(point.inner[1]).toBeLessThanOrEqual(point.outer[1]);
      expect(point.outer[0]).toBeGreaterThanOrEqual(0);
    }
  });

  /**
   * The figure the slider is there to move. It has to fall as the rate rises, and it
   * has to fall by enough to be visible: three points between 3 % and 5 % would make
   * the control a decoration.
   */
  it('falls, visibly, as the withdrawal rate rises', () => {
    const rates = [3, 4, 5, 6].map((rate) => simulate(markets, CAPITAL, rate).successRate);
    for (let i = 1; i < rates.length; i++) expect(rates[i]!).toBeLessThan(rates[i - 1]!);
    expect(rates[0]! - rates[2]!).toBeGreaterThan(0.15);
  });

  /**
   * The one thing the page says out loud that a reader would not guess: the success
   * rate is a property of the rate, not of the pile. Ten times the capital withdrawn
   * at the same percentage fails exactly as often.
   */
  it('does not care how big the capital is, only what share of it leaves', () => {
    expect(simulate(markets, CAPITAL * 10, 4).successRate).toBe(run.successRate);
    expect(simulate(markets, CAPITAL * 10, 4).final.median).toBeCloseTo(run.final.median * 10, 4);
  });

  /** The ruin curve: it can only climb, it starts at nothing, it ends at the failures. */
  it('accumulates the ruin year by year', () => {
    for (let i = 1; i < run.band.length; i++) {
      expect(run.band[i]!.ruined).toBeGreaterThanOrEqual(run.band[i - 1]!.ruined);
    }
    expect(run.band[0]!.ruined).toBe(0);
    expect(run.band[30]!.ruined).toBeCloseTo(1 - run.successRate, 12);
    expect(run.depletedPer100).toBe(Math.round((1 - run.successRate) * 100));
  });

  /**
   * What the ruin curve is on the page to answer: not whether it fails but when. On
   * these assumptions the first failure is a decade away and half of them land past
   * the twentieth year, which is exactly the thing one end-of-horizon number hides.
   */
  it('says when the danger arrives, and says nothing when it never does', () => {
    expect(run.firstRuinYear).toBeGreaterThan(5);
    expect(run.halfOfFailuresBy).toBeGreaterThan(run.firstRuinYear!);
    const safe = simulate(markets, CAPITAL, 0);
    expect(safe.successRate).toBe(1);
    expect(safe.firstRuinYear).toBeNull();
    expect(safe.halfOfFailuresBy).toBeNull();
  });

  /**
   * An account with nothing in it reaches this module before the page decides to show
   * a sentence instead of a chart, so it has to come back with something rather than a
   * NaN or a division by zero.
   */
  it('survives a capital of zero', () => {
    const empty = simulate(markets, 0, 4);
    expect(empty.withdrawal).toBe(0);
    expect(empty.final).toEqual({ p10: 0, p25: 0, median: 0, p75: 0, p90: 0 });
    expect(empty.band.every((p) => p.median === 0)).toBe(true);
  });

  it('survives a horizon of nothing at all', () => {
    const flat = simulate(drawMarkets(0, 15), CAPITAL, 4);
    expect(flat.band).toHaveLength(1);
    expect(flat.successRate).toBe(1);
  });
});

describe('the calibration table', () => {
  const rows = calibrate(markets, CAPITAL, RATES);

  it('gives every rate the same markets, so only the rate moved', () => {
    expect(rows.map((r) => r.ratePct)).toEqual(RATES);
    for (const row of rows) {
      const fan = simulate(markets, CAPITAL, row.ratePct);
      expect(row.successRate).toBe(fan.successRate);
      expect(row.medianFinal).toBeCloseTo(fan.final.median, 6);
      expect(row.withdrawal).toBeCloseTo(fan.withdrawal, 6);
    }
  });

  it('degrades monotonically down the rates', () => {
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i]!.successRate).toBeLessThan(rows[i - 1]!.successRate);
      expect(rows[i]!.medianFinal).toBeLessThan(rows[i - 1]!.medianFinal);
    }
  });
});

describe('the same market, lived in two orders', () => {
  const pair = orderingPair(markets, CAPITAL, 4);

  it('is one set of returns, so one average', () => {
    expect(pair.points).toHaveLength(31);
    expect(pair.points[0]).toEqual({ year: 0, worstFirst: CAPITAL, bestFirst: CAPITAL });
    // Drawn lognormal around ln(1 + 5 %), so the mean *simple* return of a set sits a
    // little above 5 %, and both orders share it to the last digit: it is one set.
    expect(pair.meanReturn).toBeGreaterThan(REAL_RETURN);
    expect(pair.meanReturn).toBeLessThan(REAL_RETURN + 0.06);
  });

  /**
   * The sentence the page exists for. Two portfolios, one set of yearly returns, one
   * average: the bad decade at the start empties the capital, the same decade at the
   * end leaves the reader rich.
   */
  it('ends one broke and one rich', () => {
    expect(pair.endWorstFirst).toBe(0);
    expect(pair.endBestFirst).toBeGreaterThan(CAPITAL);
  });

  /** And the proof that it is the withdrawals meeting the order, not two markets. */
  it('lands on one single figure once the withdrawals are removed', () => {
    const untouched = orderingPair(markets, CAPITAL, 0);
    expect(untouched.endWorstFirst).toBeCloseTo(untouched.endBestFirst, 6);
    expect(untouched.endWorstFirst).toBeCloseTo(pair.untouched, 6);
  });

  it('is reproducible', () => {
    expect(orderingPair(markets, CAPITAL, 4)).toEqual(pair);
  });

  it('survives a horizon of nothing at all', () => {
    const flat = orderingPair(drawMarkets(0, 15), CAPITAL, 4);
    expect(flat.points).toEqual([{ year: 0, worstFirst: CAPITAL, bestFirst: CAPITAL }]);
    expect(flat.meanReturn).toBe(0);
  });
});

describe('what the page costs to redraw', () => {
  it('is the return and the volatility the course already teaches', () => {
    expect(REAL_RETURN).toBe(0.05);
    expect(DEFAULT_VOLATILITY_PCT).toBe(15);
  });

  /**
   * The budget the brief set: the scenarios must not freeze the browser.
   *
   * A whole screen is the fan, the six calibration rows and the ordering pair. Moving
   * the withdrawal rate or the capital costs exactly that, because the markets are
   * drawn once and only replayed; moving the horizon or the volatility redraws them
   * too, and is the expensive case measured here.
   *
   * Measured on the development machine at 5 000 scenarios: 24 ms to move the rate,
   * 42 ms to move the horizon. The assertion is loose because a shared CI box is not a
   * laptop; what it is guarding is the count, so that raising SCENARIOS to a number
   * that stutters fails here instead of on a reader's screen.
   */
  it('stays inside a handful of frames for a whole screen', () => {
    const started = performance.now();
    for (let i = 0; i < 5; i++) {
      const drawn = drawMarkets(30 + i, DEFAULT_VOLATILITY_PCT);
      simulate(drawn, CAPITAL, 4);
      calibrate(drawn, CAPITAL, RATES);
      orderingPair(drawn, CAPITAL, 4);
    }
    expect((performance.now() - started) / 5).toBeLessThan(250);
  });
});
