// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VOLATILITY_PCT,
  MAX_YEARS,
  REAL_RETURN,
  SCENARIOS,
  calibrate,
  drawShocks,
  orderingPair,
  simulate,
  type Inputs,
} from './monteCarlo';

const CAPITAL = 220_000;
const RATES = [3, 3.5, 4, 4.5, 5, 5.5];
const BASE: Inputs = {
  capital: CAPITAL,
  ratePct: 4,
  years: 30,
  volatilityPct: DEFAULT_VOLATILITY_PCT,
};
const shocks = drawShocks();

describe('the one draw', () => {
  /**
   * The property the whole page rests on. A reader who reloads has to see the picture
   * they saw a minute ago, otherwise nothing they read on it can be compared with
   * anything, and a rate that looks worse might only have been drawn worse.
   */
  it('is the same on every draw', () => {
    expect(drawShocks().values).toEqual(shocks.values);
  });

  it('holds one shock per scenario for the longest horizon offered', () => {
    expect(shocks.years).toBe(MAX_YEARS);
    expect(shocks.values).toHaveLength(MAX_YEARS * SCENARIOS);
  });

  /** Standard normals: no return, no volatility, nothing a reader can move. */
  it('carries no assumption of its own', () => {
    const mean = shocks.values.reduce((sum, v) => sum + v, 0) / shocks.values.length;
    const variance =
      shocks.values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / shocks.values.length;
    expect(Math.abs(mean)).toBeLessThan(0.05);
    expect(Math.abs(Math.sqrt(variance) - 1)).toBeLessThan(0.05);
  });

  it('survives a horizon of zero', () => {
    expect(drawShocks(0).values).toHaveLength(0);
  });
});

describe('the fan of scenarios', () => {
  const run = simulate(shocks, BASE);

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
    expect(simulate(shocks, { ...BASE, ratePct: 3 }).withdrawal).toBe(6600);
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
   * The quantiles come out of a hand-written quickselect rather than a sort, so they
   * are checked against the definition they are supposed to implement.
   */
  it('reads the same deciles a full sort would', () => {
    const end = run.band[run.band.length - 1]!;
    const values = new Float64Array(SCENARIOS).fill(CAPITAL);
    const sigma = BASE.volatilityPct / 100;
    for (let year = 0; year < 30; year++) {
      for (let i = 0; i < SCENARIOS; i++) {
        const left = values[i]! - run.withdrawal;
        values[i] =
          values[i]! <= 0 || left <= 0
            ? 0
            : left *
              Math.exp(Math.log(1 + REAL_RETURN) + sigma * shocks.values[year * SCENARIOS + i]!);
      }
    }
    const sorted = values.slice().sort();
    const at = (q: number) => sorted[Math.floor(SCENARIOS * q)]!;
    expect(end.outer[0]).toBeCloseTo(at(0.1), 6);
    expect(end.inner[0]).toBeCloseTo(at(0.25), 6);
    expect(end.median).toBeCloseTo(at(0.5), 6);
    expect(end.inner[1]).toBeCloseTo(at(0.75), 6);
    expect(end.outer[1]).toBeCloseTo(at(0.9), 6);
  });

  /**
   * The figure the slider is there to move. It has to fall as the rate rises, and it
   * has to fall by enough to be visible: three points between 3 % and 5 % would make
   * the control a decoration.
   */
  it('falls, visibly, as the withdrawal rate rises', () => {
    const rates = [3, 4, 5, 6].map((ratePct) => simulate(shocks, { ...BASE, ratePct }).successRate);
    for (let i = 1; i < rates.length; i++) expect(rates[i]!).toBeLessThan(rates[i - 1]!);
    expect(rates[0]! - rates[2]!).toBeGreaterThan(0.15);
  });

  /**
   * The one thing the page says out loud that a reader would not guess: the success
   * rate is a property of the rate, not of the pile. Ten times the capital withdrawn
   * at the same percentage fails exactly as often.
   */
  it('does not care how big the capital is, only what share of it leaves', () => {
    const rich = simulate(shocks, { ...BASE, capital: CAPITAL * 10 });
    expect(rich.successRate).toBe(run.successRate);
    expect(rich.final.median).toBeCloseTo(run.final.median * 10, 4);
  });

  /** A longer horizon extends the same futures rather than dealing new ones. */
  it('keeps the years it has already drawn when the horizon grows', () => {
    const longer = simulate(shocks, { ...BASE, years: 40 });
    expect(longer.band.slice(0, 31)).toEqual(run.band);
  });

  /** The ruin curve: it can only climb, it starts at nothing, it ends at the failures. */
  it('accumulates the ruin year by year', () => {
    for (let i = 1; i < run.band.length; i++) {
      expect(run.band[i]!.ruined).toBeGreaterThanOrEqual(run.band[i - 1]!.ruined);
    }
    expect(run.band[0]!.ruined).toBe(0);
    expect(run.band[30]!.ruined).toBeCloseTo(1 - run.successRate, 12);
    expect(run.depletedPer100).toBe(100 - Math.round(run.successRate * 100));
  });

  // 345 ruined in 3 000: 88.5 % success and 11.5 depleted would both round up, to 101.
  it('splits a hundred scenarios between the success shown and the depleted', () => {
    const tie = simulate(shocks, { ...BASE, ratePct: 5.3, volatilityPct: 5 });
    expect(Math.round(tie.successRate * SCENARIOS)).toBe(SCENARIOS - 345);
    expect(Math.round(tie.successRate * 100) + tie.depletedPer100).toBe(100);
  });

  it('dates half of the failures by the year the count reaches it', () => {
    const run = simulate(shocks, { ...BASE, ratePct: 6.5, years: 20, volatilityPct: 5 });
    const count = (year: number) => Math.round(run.band[year]!.ruined * SCENARIOS);
    // 115 of 230 by year 19, which 115 / 3000 * 3000 misses by an ulp.
    expect([count(19), count(20)]).toEqual([115, 230]);
    expect(run.halfOfFailuresBy).toBe(19);
  });

  /**
   * What the ruin curve is on the page to answer: not whether it fails but when. On
   * these assumptions the first failure is years away and half of them land past the
   * twentieth year, which is exactly the thing one end-of-horizon number hides.
   */
  it('says when the danger arrives, and says nothing when it never does', () => {
    expect(run.firstRuinYear).toBeGreaterThan(5);
    expect(run.halfOfFailuresBy).toBeGreaterThan(run.firstRuinYear!);
    const safe = simulate(shocks, { ...BASE, ratePct: 0 });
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
    const empty = simulate(shocks, { ...BASE, capital: 0 });
    expect(empty.withdrawal).toBe(0);
    expect(empty.final).toEqual({ p10: 0, p25: 0, median: 0, p75: 0, p90: 0 });
    expect(empty.band.every((p) => p.median === 0)).toBe(true);
  });

  it('survives a horizon of nothing at all', () => {
    const flat = simulate(shocks, { ...BASE, years: 0 });
    expect(flat.band).toHaveLength(1);
    expect(flat.successRate).toBe(1);
  });

  /** A horizon past the draw is clamped rather than reading past the end of it. */
  it('refuses to run further than it has drawn', () => {
    const beyond = simulate(shocks, { ...BASE, years: MAX_YEARS + 20 });
    expect(beyond.band).toHaveLength(MAX_YEARS + 1);
    expect(beyond.band.every((p) => Number.isFinite(p.median))).toBe(true);
  });
});

describe('the calibration table', () => {
  const rows = calibrate(shocks, BASE, RATES);

  it('gives every rate the same markets, so only the rate moved', () => {
    expect(rows.map((r) => r.ratePct)).toEqual(RATES);
    for (const row of rows) {
      const fan = simulate(shocks, { ...BASE, ratePct: row.ratePct });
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
  const pair = orderingPair(shocks, BASE);

  it('is one set of returns, so one compound return', () => {
    expect(pair.points).toHaveLength(31);
    expect(pair.points[0]).toEqual({ year: 0, worstFirst: CAPITAL, bestFirst: CAPITAL });
    // The geometric mean, so it is directly comparable with the 5 % the page states
    // rather than the arithmetic mean, which a lognormal draw pushes above it.
    expect(pair.compoundReturn).toBeCloseTo((pair.untouched / CAPITAL) ** (1 / 30) - 1, 12);
    expect(Math.abs(pair.compoundReturn - REAL_RETURN)).toBeLessThan(0.03);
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
    const untouched = orderingPair(shocks, { ...BASE, ratePct: 0 });
    expect(untouched.endWorstFirst).toBeCloseTo(untouched.endBestFirst, 6);
    expect(untouched.endWorstFirst).toBeCloseTo(pair.untouched, 6);
  });

  it('is reproducible', () => {
    expect(orderingPair(shocks, BASE)).toEqual(pair);
  });

  it('survives a horizon of nothing at all', () => {
    const flat = orderingPair(shocks, { ...BASE, years: 0 });
    expect(flat.points).toEqual([{ year: 0, worstFirst: CAPITAL, bestFirst: CAPITAL }]);
    expect(flat.compoundReturn).toBe(0);
  });
});

/**
 * The growth factors a replay computes, counted through the one exponential all of them go
 * through: `factorOf` is the only caller of `Math.exp` in `monteCarlo.ts`, and it is
 * called once per scenario-year a replay walks. So this counts the work itself rather than
 * the time some machine took to do it.
 */
function factorsComputed(replay: () => void): number {
  const exp = Math.exp;
  let computed = 0;
  Math.exp = (x: number) => {
    computed++;
    return exp(x);
  };
  try {
    replay();
  } finally {
    Math.exp = exp;
  }
  return computed;
}

/**
 * What one whole screen is allowed to compute, in growth factors.
 *
 * Two full replays of `SCENARIOS` scenarios over the `MAX_YEARS` years drawn is three
 * hundred thousand of them, and the screen measures 282 258: the fan stops paying for a
 * scenario the year it is ruined, and the ordering pair adds fifty. Written out rather
 * than derived from those two constants, because a ceiling computed from what it
 * measures can never be exceeded, and raising either of them is exactly what this is
 * here to catch. Ten per cent of room, so a model whose ruin arrives a little earlier or
 * later stays green, while the smallest rise anyone would bother making to either
 * constant lands well past it.
 */
const SCREEN_BUDGET = 310_000;

describe('what the page costs to redraw', () => {
  it('is the return and the volatility the course already teaches', () => {
    expect(REAL_RETURN).toBe(0.05);
    expect(DEFAULT_VOLATILITY_PCT).toBe(15);
  });

  /**
   * The budget: the scenarios must not freeze the browser.
   *
   * A whole screen is the fan, the calibration rows and the ordering pair, and no control
   * the reader can move costs more than that, the shocks being drawn once for the page.
   * It is counted in growth factors, the unit the work is actually made of.
   *
   * A wall clock cannot hold this ceiling from either side: it fails on a machine that is
   * merely busy, which says nothing about the code, and it passes the very regression it
   * would be watching, since a count that drops the frame rate into the teens still
   * measures well inside a millisecond budget here. Counting the work makes the ceiling
   * exact on any machine, under any load.
   */
  it('replays a whole screen within its count of growth factors', () => {
    const inputs = { ...BASE, years: MAX_YEARS };
    const factors = factorsComputed(() => {
      simulate(shocks, inputs);
      calibrate(shocks, inputs, RATES);
      orderingPair(shocks, inputs);
    });
    expect(factors).toBeLessThanOrEqual(SCREEN_BUDGET);
  });

  /**
   * The saving `calibrate` is built around, asserted rather than described: every rate
   * meets the same growth factor, so the six rows cost one exponential per scenario-year
   * and not six. Undoing it is the one change that multiplies the count above without
   * touching a single constant.
   */
  it('pays one growth factor per scenario-year for the whole table', () => {
    const oneRate = factorsComputed(() => calibrate(shocks, BASE, [4]));
    const sixRates = factorsComputed(() => calibrate(shocks, BASE, RATES));
    expect(oneRate).toBe(BASE.years * SCENARIOS);
    expect(sixRates).toBe(oneRate);
  });
});
