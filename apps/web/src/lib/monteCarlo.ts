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
 * The markets are drawn once and replayed. `drawMarkets` produces the yearly growth
 * factors, `simulate` only ever does arithmetic on them. That is what makes the
 * withdrawal slider cheap enough to drag, and it is also what lets the calibration
 * table claim that only the rate moved: every rate meets the same thousands of market
 * histories, factor for factor.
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

/**
 * The real return the course already names, in `arithmetique-du-long-terme#3` ("of the
 * order of 5 % a year" for developed-market equities over more than a century) and again
 * in `flux-reserve-et-discipline#0`, which pairs it with the 4 % withdrawal. Real, so
 * inflation is already out and every amount on the page is in today's euros.
 */
export const REAL_RETURN = 0.05;

/**
 * The low end of the range the course gives for a world equity portfolio in
 * `risque-horizon-allocation#0` ("15 to 20 %"). The low end, because the page starts
 * from the most favourable reading of its own course and lets the reader raise it.
 */
export const DEFAULT_VOLATILITY_PCT = 15;

/**
 * Scenarios per run. Measured rather than chosen: at 30 years, drawing the markets
 * costs about 1 ms per thousand scenarios and replaying them about 0.6 ms, so five
 * thousand keeps a whole screen (the fan, the ruin curve and the six calibration rows)
 * inside a single 60 Hz frame while the reader drags a slider. Ten thousand doubles
 * that for bands the eye cannot tell apart. The timing case in `monteCarlo.test.ts`
 * is what stops this growing quietly.
 */
export const SCENARIOS = 5000;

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
 * The market histories every chart on the page is read off: one yearly growth factor
 * per scenario per year, laid out year by year so a run walks the array in order.
 *
 * It depends on the horizon and the volatility and on nothing else. Neither the
 * capital nor the withdrawal rate can change a single factor, which is the whole
 * point: moving the rate slider re-reads these numbers, it does not redraw them.
 */
export interface Markets {
  years: number;
  volatilityPct: number;
  /** `factors[year * SCENARIOS + scenario]`, and every value is strictly positive. */
  factors: Float64Array;
}

export function drawMarkets(years: number, volatilityPct: number): Markets {
  const random = generator(SEED);
  const drift = Math.log(1 + REAL_RETURN);
  const sigma = volatilityPct / 100;
  const factors = new Float64Array(Math.max(0, years) * SCENARIOS);
  for (let i = 0; i < factors.length; i++) factors[i] = Math.exp(drift + sigma * normal(random));
  return { years: Math.max(0, years), volatilityPct, factors };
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

const at = (sorted: Float64Array, q: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;

/**
 * Replays the markets against one capital and one withdrawal rate.
 *
 * The withdrawal comes out at the start of the year, before that year's return: it is
 * the unfavourable timing, and it is the one that describes somebody actually living
 * off the capital rather than finding out in December what they could have spent. It
 * is constant in today's euros, which is the 4 % rule as the course states it: the
 * initial capital sets the amount, and inflation is already out of the model.
 */
export function simulate(markets: Markets, capital: number, ratePct: number): Simulation {
  const { years, factors } = markets;
  const withdrawal = capital * (ratePct / 100);
  const values = new Float64Array(SCENARIOS).fill(capital);
  const sorted = new Float64Array(SCENARIOS);
  const band: BandPoint[] = [];
  let ruined = 0;
  let firstRuinYear: number | null = null;

  const point = (year: number): BandPoint => {
    sorted.set(values);
    sorted.sort();
    return {
      year,
      outer: [at(sorted, 0.1), at(sorted, 0.9)],
      inner: [at(sorted, 0.25), at(sorted, 0.75)],
      median: at(sorted, 0.5),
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
        values[i] = left * factors[row + i]!;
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
 * The same capital, the same horizon, the same markets, one row per withdrawal rate.
 *
 * It runs the scenarios again rather than reading the fan, but it never builds the
 * per-year bands, so a row costs a fraction of a full `simulate`.
 */
export function calibrate(markets: Markets, capital: number, rates: number[]): CalibrationRow[] {
  const { years, factors } = markets;
  const values = new Float64Array(SCENARIOS);
  const sorted = new Float64Array(SCENARIOS);

  return rates.map((ratePct) => {
    const withdrawal = capital * (ratePct / 100);
    values.fill(capital);
    let ruined = 0;
    for (let year = 0; year < years; year++) {
      const row = year * SCENARIOS;
      for (let i = 0; i < SCENARIOS; i++) {
        const value = values[i]!;
        if (value <= 0) continue;
        const left = value - withdrawal;
        if (left <= 0) {
          values[i] = 0;
          ruined++;
        } else {
          values[i] = left * factors[row + i]!;
        }
      }
    }
    sorted.set(values);
    sorted.sort();
    return {
      ratePct,
      withdrawal,
      successRate: (SCENARIOS - ruined) / SCENARIOS,
      medianFinal: at(sorted, 0.5),
    };
  });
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
  /** The mean yearly return of the set, the same one in both orders. */
  meanReturn: number;
}

/**
 * The first of the drawn futures, lived twice: worst years first, then best years first.
 *
 * Sorting one drawn set is the extreme case of the sequence, and it is stated as such
 * on screen. It is also the only honest way to hold "the same average return" fixed
 * while moving nothing but the order, which is the claim the page exists to make.
 */
export function orderingPair(markets: Markets, capital: number, ratePct: number): Ordering {
  const { years, factors } = markets;
  const drawn: number[] = [];
  for (let year = 0; year < years; year++) drawn.push(factors[year * SCENARIOS]!);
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

  return {
    points: worst.map((value, year) => ({ year, worstFirst: value, bestFirst: best[year]! })),
    endWorstFirst: worst[worst.length - 1]!,
    endBestFirst: best[best.length - 1]!,
    untouched: drawn.reduce((product, factor) => product * factor, capital),
    meanReturn: years ? drawn.reduce((sum, factor) => sum + (factor - 1), 0) / years : 0,
  };
}
