import { Decimal } from 'decimal.js';
import { round2 } from '@badlen/shared';

/**
 * The rate the long-term projection falls back to, a conservative broad-ETF ongoing
 * charge, and the only number this file invents.
 *
 * A whole-portfolio fallback, not a per-line one: used only when no priced line declares
 * a TER. Once one does, its value-weighted average is applied to every invested euro,
 * undeclared lines included, so one cheap line pulls the whole projection down. The web
 * copy says which of the two it shows, off the same null.
 */
const DEFAULT_TER_PCT = 0.2;

/** How far ahead the cost of ongoing charges is carried. */
const PROJECTION_YEARS = 20;

/**
 * The line kinds an ongoing charge and a sector breakdown can be read off. Crypto has
 * neither, and counting it as zero would lower the average charge.
 */
export const INVESTED_KINDS = ['etf', 'fund', 'stock'];

/**
 * The kinds that carry an ongoing charge. A share has none, so charging it the average
 * fund rate invented a cost and listed it as a fee to fill in.
 */
export const FUND_KINDS = ['etf', 'fund'];

/** One line the projection weighs: what it is worth, and what it declares it costs. */
export interface RatedLine {
  /** EUR, or null when the line has no known price. It is then outside the base. */
  value: Decimal.Value | null;
  /** Ongoing charge as a percentage per year, or null when nobody entered one. */
  ter: number | null;
}

/** What the projection is, and what it rests on. */
export interface OngoingCharges {
  /** The lines' value, to the cent: the base every rate below is applied to. */
  investedValue: Decimal;
  /** The part of that base whose line declares a rate. What `avgTer` averages over. */
  ratedValue: Decimal;
  /** Value-weighted average ongoing charge, or null when nothing declares one. */
  avgTer: number | null;
  /** Today's value held flat, charged at `ter` every year for `years`. */
  projected: { years: number; ter: number; amount: number };
  /**
   * The same cost accumulating, one point per year from 0 to `years`, ending on
   * `projected.amount` by construction.
   */
  costCurve: { year: number; cost: number }[];
}

/**
 * The cost of ongoing charges, projected: one rule, so the fees page and the Analyse tab
 * cannot answer differently about the same euros. Today's value held flat for
 * `PROJECTION_YEARS` at the average TER (or `DEFAULT_TER_PCT`); lines with no price are
 * outside the base. An order of magnitude, not a total anyone will pay.
 *
 * Runs at the unrounded average; only what is shown is rounded, so the projection agrees
 * with the rate printed beside it.
 */
export function projectOngoingCharges(lines: RatedLine[]): OngoingCharges {
  let investedValue = new Decimal(0);
  let ratedValue = new Decimal(0);
  let ratedAnnual = new Decimal(0);

  for (const line of lines) {
    // Counting an unpriced line as zero would quietly lower the average TER.
    if (line.value === null) continue;
    investedValue = investedValue.plus(line.value);
    if (line.ter === null) continue;
    ratedValue = ratedValue.plus(line.value);
    ratedAnnual = ratedAnnual.plus(new Decimal(line.value).mul(line.ter).div(100));
  }

  const avgTer = ratedValue.gt(0) ? ratedAnnual.div(ratedValue).mul(100).toNumber() : null;
  const rate = avgTer ?? DEFAULT_TER_PCT;
  const annual = investedValue.mul(rate).div(100);

  return {
    investedValue,
    ratedValue,
    avgTer: avgTer != null ? round2(avgTer) : null,
    projected: {
      years: PROJECTION_YEARS,
      ter: round2(rate),
      amount: round2(annual.mul(PROJECTION_YEARS)),
    },
    costCurve: Array.from({ length: PROJECTION_YEARS + 1 }, (_, year) => ({
      year,
      cost: round2(annual.mul(year)),
    })),
  };
}
