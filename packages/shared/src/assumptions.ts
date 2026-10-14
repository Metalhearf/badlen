import { round2 } from './money.js';

/**
 * The default figures the projections and the simulators start from, so a page drawing a
 * curve and a server dating the milestones under it cannot open on two different numbers.
 *
 * What belongs here is a figure the product chose and offers as a starting point. A
 * figure somebody else sets (the SMIC, the HCSF ceiling, a tax rate) is not an assumption
 * and needs a source and a date rather than a name: see `external-rules.ts`.
 *
 * Percentages are held as percent, because that is what the reader's fields and the query
 * string carry.
 */

/**
 * The annual growth rate the wealth projection opens on, in percent. A chosen value: no
 * source is claimed for it and none should be invented. The field beside the curve and
 * `?rate=` are there for a reader with an opinion.
 */
export const DEFAULT_GROWTH_RATE_PCT = 5;

/**
 * The withdrawal rate the "how much capital would cover my expenses" figures use, in
 * percent. Not a product invention: the course anchors it at
 * `flux-reserve-et-discipline#0` and `monteCarlo.intro` says what it is worth.
 *
 * Percent, like everything here: it drives a passive income (`net * rate`) and the
 * capital that would produce one (`expenses / rate`), so callers divide by 100 at the
 * point of use.
 */
export const SAFE_WITHDRAWAL_RATE_PCT = 4;

/**
 * The long-run real return of a developed-market equity portfolio, in percent, as the
 * course names it in `arithmetique-du-long-terme#3`. Real, so inflation is already out of
 * it and an amount grown at this rate is in today's euros.
 *
 * The nominal-facing tools derive their figure with `realToNominalPct` rather than
 * restating one, so the pair they show is arithmetically this pair.
 */
export const EQUITY_REAL_RETURN_PCT = 5;

/**
 * The inflation the product assumes when it has to assume one, in percent: the regime the
 * course states in `arithmetique-du-long-terme#1`, the central bank's medium-term target.
 * A worked example in that same section uses another figure; an illustration is not the
 * assumption.
 */
export const INFLATION_PCT = 2;

/**
 * The nominal rate that yields `realPct` once `INFLATION_PCT` is taken out, in percent.
 *
 * The course's own arithmetic, from `arithmetique-du-long-terme#1`: real is obtained by
 * dividing and not by subtracting, so the nominal is the multiplication back. At 5 % real
 * and 2 % inflation that is 7.1 % and not 7 %, which is why it is computed.
 *
 * Rounded to two decimals because the result lands in a field a reader edits.
 */
export function realToNominalPct(realPct: number): number {
  const nominal = ((1 + realPct / 100) * (1 + INFLATION_PCT / 100) - 1) * 100;
  return round2(nominal);
}
