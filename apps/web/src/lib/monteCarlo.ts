/**
 * A few thousand futures for one portfolio, and the two orders of one single future.
 *
 * The Learn area teaches the 4 % rule against an average return. This module is what
 * lets the same area say the rest of it: the average almost never happens, and the
 * order in which the good and the bad years arrive decides the outcome as much as
 * their mean does. Nothing here is a forecast. It produces a comparison between
 * withdrawal rates, on assumptions the page states on screen.
 *
 * Four properties are deliberate, and each is asserted in `monteCarlo.test.ts`.
 *
 * It is reproducible. The generator is seeded, so a reader who reloads sees the same
 * picture and can trust that what changed is what they changed. A page that reshuffles
 * on every render teaches nothing, because two readings of it cannot be compared.
 *
 * The randomness is drawn once, for the longest horizon the page offers, and every
 * result is a replay of it. `drawShocks` produces standard normals and nothing else,
 * so no control the reader touches can redraw them: a longer horizon extends the same
 * futures instead of dealing new ones, and every withdrawal rate in the calibration
 * table meets the same thousands of market histories, shock for shock. It is also what
 * makes a slider cheap enough to drag.
 *
 * Returns are lognormal rather than normal. A normal return can fall below -100 %,
 * which is not a market, and the course states the 5 % figure as a long-run compound
 * return (the geometric mean, the only one that composes). Drawing the *log* return
 * around `ln(1 + 5 %)` is what makes 5 % the median compounded year rather than an
 * arithmetic average that no portfolio ever earns. Its tails are still far thinner
 * than a real market's, which is why the page says so in as many words.
 *
 * The result is percentile bands, never a bundle of individual paths. A hundred
 * overlapping thin lines read as texture and the eye cannot tell where the mass is;
 * a band says "nine cases in ten land in here", which is the actual claim.
 */

import { EQUITY_REAL_RETURN_PCT } from '@badlen/shared';

/**
 * The real return the course already names, as a fraction rather than a percent because
 * everything below compounds with it.
 *
 * The figure and its course anchors are `EQUITY_REAL_RETURN_PCT`, which every simulator
 * now opens on: this file stated it first and correctly, and what it lacked was anywhere
 * for the other four screens to read it from. Real, so inflation is already out and every
 * amount on the page is in today's euros.
 */
export const REAL_RETURN = EQUITY_REAL_RETURN_PCT / 100;

/**
 * The low end of the range the course gives for a world equity portfolio in
 * `risque-horizon-allocation#0` ("15 to 20 %"). The low end, because the page starts
 * from the most favourable reading of its own course and lets the reader raise it.
 */
export const DEFAULT_VOLATILITY_PCT = 15;

/** The longest horizon the page offers, and so the depth of the one draw. */
export const MAX_YEARS = 50;

/**
 * Scenarios per run, measured rather than chosen.
 *
 * A band edge is an order statistic, so it needs enough draws to sit still: at a
 * thousand scenarios the ninth decile of the fan is visibly ragged. Frame rate pulls
 * the other way. Dragging the withdrawal rate in Chromium on the development machine,
 * one value change per animation frame, runs at 48, 43, 38, 30 and 19 frames a second
 * at 1 000, 2 000, 3 000, 5 000 and 10 000 scenarios, and dragging the horizon (which
 * also replays the six calibration rows) at 48, 33, 26, 18 and 13.
 *
 * Three thousand is where the two curves cross: the bands are indistinguishable from
 * the ten-thousand ones at the size they are drawn, and both sliders stay above the
 * mid twenties. What stops this growing quietly is the budget in `monteCarlo.test.ts`,
 * which counts the growth factors a whole screen computes rather than the milliseconds
 * some machine spent computing them.
 */
export const SCENARIOS = 3000;

/** The one seed. Everything the page draws comes from it. */
const SEED = 0x5eed_1a17;

/** mulberry32: small, fast, and good enough for a drawing. */
function generator(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box-Muller: two uniforms give one standard normal. */
function normal(random: () => number): number {
  let u = 0;
  while (u === 0) u = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

/**
 * The one draw the whole page is read off: a standard normal per scenario per year,
 * laid out year by year so a replay walks the array in order.
 *
 * Deliberately free of every assumption. The return and the volatility are applied at
 * replay time, so nothing the reader can move redraws a single number here.
 */
export interface Shocks {
  years: number;
  /** `values[year * SCENARIOS + scenario]`. */
  values: Float64Array;
}

export function drawShocks(years: number = MAX_YEARS): Shocks {
  const random = generator(SEED);
  const span = Math.max(0, years);
  const values = new Float64Array(span * SCENARIOS);
  for (let i = 0; i < values.length; i++) values[i] = normal(random);
  return { years: span, values };
}

/**
 * Everything the reader has set except the rate.
 *
 * Split out from `Inputs` so the calibration table can be memoised on it: the table
 * walks the rates itself, so dragging the withdrawal slider must not re-run its six
 * replays. Leaving the rate in cost eleven frames a second, measured.
 */
export interface Conditions {
  /** Starting capital, in today's euros. */
  capital: number;
  years: number;
  /** Yearly volatility in percent, e.g. 15. */
  volatilityPct: number;
}

/** The conditions, plus the one rate the fan and the ordering pair are drawn at. */
export interface Inputs extends Conditions {
  /** Yearly withdrawal as a percentage of the starting capital, e.g. 4. */
  ratePct: number;
}

/** One year of the fan, and of the ruin curve, which read the same array. */
export interface BandPoint {
  year: number;
  /** `[p10, p90]`, the shape a recharts <Area> reads as a range. Nine cases in ten. */
  outer: [number, number];
  /** `[p25, p75]`, the denser band inside it. One case in two. */
  inner: [number, number];
  /** The median capital that year. */
  median: number;
  /** Share of scenarios already exhausted by that year, between 0 and 1. */
  ruined: number;
}

export interface Simulation {
  /** The yearly amount withdrawn, constant in today's euros. */
  withdrawal: number;
  /** Scenarios where the capital never reached zero, between 0 and 1. */
  successRate: number;
  /** The complement, out of a hundred, which is what the page says when a decile is 0. */
  depletedPer100: number;
  band: BandPoint[];
  /** Where the capital lands at the horizon. */
  final: { p10: number; p25: number; median: number; p75: number; p90: number };
  /**
   * The first year in which any scenario at all has run dry, and the year by which
   * half of the failures have happened. Null when nothing fails: a page that answers
   * "when does the danger arrive" has to be able to answer "it does not".
   */
  firstRuinYear: number | null;
  halfOfFailuresBy: number | null;
}

/**
 * The k-th smallest value of `a[lo..hi]`, by partitioning rather than by sorting, and
 * leaving the range partitioned around it.
 *
 * Quickselect, because the page wants five order statistics out of every year and not
 * a sorted year. Even against a native `TypedArray.sort` the five nested selections
 * below come out at about 5 ms per thirty-year run against 12, measured at five
 * thousand scenarios, and that difference is most of what a slider drag costs.
 */
function select(a: Float64Array, lo0: number, hi0: number, k: number): number {
  let lo = lo0;
  let hi = hi0;
  while (lo < hi) {
    const pivot = a[(lo + hi) >> 1]!;
    let i = lo;
    let j = hi;
    // Hoare's partition. Equal values are swapped rather than skipped, which is what
    // keeps a column of mostly-zero (ruined) scenarios balanced.
    while (i <= j) {
      while (a[i]! < pivot) i++;
      while (a[j]! > pivot) j--;
      if (i <= j) {
        const swap = a[i]!;
        a[i] = a[j]!;
        a[j] = swap;
        i++;
        j--;
      }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else return a[k]!;
  }
  return a[lo] ?? 0;
}

/**
 * The five band boundaries of one column, over a scratch buffer it is free to permute.
 *
 * The median is selected first, which partitions the column in two; each quartile is
 * then selected inside its own half and each decile inside its own quarter, so the
 * work halves at every step instead of being paid five times over.
 */
function quantiles(column: Float64Array) {
  const n = column.length;
  const last = n - 1;
  const k = (q: number) => Math.min(last, Math.floor(n * q));
  const kMedian = k(0.5);
  const kQuartile = k(0.25);
  const kUpper = k(0.75);
  return {
    median: select(column, 0, last, kMedian),
    p25: select(column, 0, Math.max(0, kMedian - 1), kQuartile),
    p10: select(column, 0, Math.max(0, kQuartile - 1), k(0.1)),
    p75: select(column, Math.min(last, kMedian + 1), last, kUpper),
    p90: select(column, Math.min(last, kUpper + 1), last, k(0.9)),
  };
}

/** The compounding drift the shocks are drawn around. */
const DRIFT = Math.log(1 + REAL_RETURN);

/** The growth factor of one year, from its shock. */
const factorOf = (shock: number, sigma: number) => Math.exp(DRIFT + sigma * shock);

/**
 * Replays the shocks against one capital, one rate, one horizon and one volatility.
 *
 * The withdrawal comes out at the start of the year, before that year's return: it is
 * the unfavourable timing, and it is the one that describes somebody actually living
 * off the capital rather than finding out in December what they could have spent. It
 * is constant in today's euros, which is the 4 % rule as the course states it: the
 * initial capital sets the amount, and inflation is already out of the model.
 */
export function simulate(shocks: Shocks, inputs: Inputs): Simulation {
  const { capital, ratePct, volatilityPct } = inputs;
  const years = Math.min(inputs.years, shocks.years);
  const withdrawal = capital * (ratePct / 100);
  const sigma = volatilityPct / 100;
  const values = new Float64Array(SCENARIOS).fill(capital);
  const column = new Float64Array(SCENARIOS);
  const band: BandPoint[] = [];
  let ruined = 0;
  let firstRuinYear: number | null = null;

  const point = (year: number): BandPoint => {
    column.set(values);
    const q = quantiles(column);
    return {
      year,
      outer: [q.p10, q.p90],
      inner: [q.p25, q.p75],
      median: q.median,
      ruined: ruined / SCENARIOS,
    };
  };

  band.push(point(0));
  for (let year = 1; year <= years; year++) {
    const row = (year - 1) * SCENARIOS;
    for (let i = 0; i < SCENARIOS; i++) {
      const value = values[i]!;
      if (value <= 0) continue;
      const left = value - withdrawal;
      if (left <= 0) {
        values[i] = 0;
        ruined++;
        if (firstRuinYear === null) firstRuinYear = year;
      } else {
        values[i] = left * factorOf(shocks.values[row + i]!, sigma);
      }
    }
    band.push(point(year));
  }

  const last = band[band.length - 1]!;
  const half = ruined / 2;
  const halfway = ruined > 0 ? band.find((p) => p.ruined * SCENARIOS >= half) : undefined;
  return {
    withdrawal,
    successRate: (SCENARIOS - ruined) / SCENARIOS,
    depletedPer100: Math.round((ruined / SCENARIOS) * 100),
    band,
    final: {
      p10: last.outer[0],
      p25: last.inner[0],
      median: last.median,
      p75: last.inner[1],
      p90: last.outer[1],
    },
    firstRuinYear,
    halfOfFailuresBy: halfway ? halfway.year : null,
  };
}

/** One line of the calibration table. */
export interface CalibrationRow {
  ratePct: number;
  withdrawal: number;
  successRate: number;
  medianFinal: number;
}

/**
 * The same capital, the same horizon, the same shocks, one row per withdrawal rate.
 *
 * Every rate is advanced together, year by year, so the growth factor of a given
 * scenario-year is computed once and applied to all six. That `Math.exp` is most of
 * what a replay costs, and paying it once instead of six times is what keeps the
 * horizon slider draggable.
 */
export function calibrate(
  shocks: Shocks,
  conditions: Conditions,
  rates: number[],
): CalibrationRow[] {
  const { capital, volatilityPct } = conditions;
  const years = Math.min(conditions.years, shocks.years);
  const sigma = volatilityPct / 100;
  const runs = rates.map((ratePct) => ({
    ratePct,
    withdrawal: capital * (ratePct / 100),
    values: new Float64Array(SCENARIOS).fill(capital),
    ruined: 0,
  }));

  for (let year = 0; year < years; year++) {
    const row = year * SCENARIOS;
    for (let i = 0; i < SCENARIOS; i++) {
      const factor = factorOf(shocks.values[row + i]!, sigma);
      for (const run of runs) {
        const value = run.values[i]!;
        if (value <= 0) continue;
        const left = value - run.withdrawal;
        if (left <= 0) {
          run.values[i] = 0;
          run.ruined++;
        } else {
          run.values[i] = left * factor;
        }
      }
    }
  }

  return runs.map((run) => ({
    ratePct: run.ratePct,
    withdrawal: run.withdrawal,
    successRate: (SCENARIOS - run.ruined) / SCENARIOS,
    medianFinal: quantiles(run.values).median,
  }));
}

/** One year of the ordering illustration: the same market, lived in two orders. */
export interface OrderingPoint {
  year: number;
  worstFirst: number;
  bestFirst: number;
}

export interface Ordering {
  points: OrderingPoint[];
  endWorstFirst: number;
  endBestFirst: number;
  /**
   * Where those very same returns land with no withdrawal at all. Identical in both
   * orders, because multiplication does not care about order: this is the figure that
   * proves the gap above is the withdrawals meeting the sequence, and not two different
   * markets.
   */
  untouched: number;
  /**
   * The compound yearly return of the set, identical in both orders.
   *
   * The geometric mean and not the arithmetic one, for the reason the course gives in
   * `arithmetique-du-long-terme#4`: only the geometric mean composes. It is also the
   * only one comparable with the 5 % the page states, since the arithmetic mean of a
   * lognormal draw sits above it by roughly half the variance and would read on screen
   * as a second, contradictory assumption.
   */
  compoundReturn: number;
}

/**
 * The first of the drawn futures, lived twice: worst years first, then best years first.
 *
 * Sorting one drawn set is the extreme case of the sequence, and it is stated as such
 * on screen. It is also the only honest way to hold "the same average return" fixed
 * while moving nothing but the order, which is the claim the page exists to make.
 */
export function orderingPair(shocks: Shocks, inputs: Inputs): Ordering {
  const { capital, ratePct, volatilityPct } = inputs;
  const years = Math.min(inputs.years, shocks.years);
  const sigma = volatilityPct / 100;
  const drawn: number[] = [];
  for (let year = 0; year < years; year++) {
    drawn.push(factorOf(shocks.values[year * SCENARIOS]!, sigma));
  }
  drawn.sort((a, b) => a - b);
  const withdrawal = capital * (ratePct / 100);

  const run = (order: number[]) => {
    const path = [capital];
    let value = capital;
    for (const factor of order) {
      value = value > withdrawal ? (value - withdrawal) * factor : 0;
      path.push(value);
    }
    return path;
  };

  const worst = run(drawn);
  const best = run([...drawn].reverse());
  const product = drawn.reduce((total, factor) => total * factor, 1);

  return {
    points: worst.map((value, year) => ({ year, worstFirst: value, bestFirst: best[year]! })),
    endWorstFirst: worst[worst.length - 1]!,
    endBestFirst: best[best.length - 1]!,
    untouched: capital * product,
    compoundReturn: years ? product ** (1 / years) - 1 : 0,
  };
}
