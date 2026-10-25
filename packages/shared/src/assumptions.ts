import { round2 } from './money.js';

/**
 * The default figures the projections and the simulators start from, so a page and the
 * server cannot open on two numbers. Only figures the product chose: one somebody else
 * sets needs a source and a date (`external-rules.ts`). Held as percent, as the fields and
 * the query string carry them.
 */

/** The annual growth rate the wealth projection opens on, in percent. Chosen; no source. */
export const DEFAULT_GROWTH_RATE_PCT = 5;

/**
 * The withdrawal rate of the "how much capital would cover my expenses" figures, in
 * percent: anchored by the course at `flux-reserve-et-discipline#0`, weighed by
 * `monteCarlo.intro`.
 */
export const SAFE_WITHDRAWAL_RATE_PCT = 4;

/**
 * The long-run real return of a developed-market equity portfolio, in percent, as the
 * course names it in `arithmetique-du-long-terme#3`: today's euros. Nominal tools derive
 * theirs with `realToNominalPct`.
 */
export const EQUITY_REAL_RETURN_PCT = 5;

/**
 * The inflation the product assumes, in percent: the central bank's medium-term target,
 * as the course states it in `arithmetique-du-long-terme#1`.
 */
export const INFLATION_PCT = 2;

/**
 * The nominal rate that yields `realPct` once `INFLATION_PCT` is taken out, in percent,
 * by the course's arithmetic (`arithmetique-du-long-terme#1`): multiplied, not added, so
 * 5 % real at 2 % inflation is 7.1 %. Rounded for the field it lands in.
 */
export function realToNominalPct(realPct: number): number {
  const nominal = ((1 + realPct / 100) * (1 + INFLATION_PCT / 100) - 1) * 100;
  return round2(nominal);
}
