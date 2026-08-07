import { Decimal } from 'decimal.js';
import { round2 } from '../common/num';

/**
 * The rate the long-term projection falls back to (a conservative broad-ETF ongoing
 * charge), and the only number this file invents.
 *
 * It is a whole-portfolio fallback, not a per-line one, and the difference is worth
 * stating because it is the opposite of what a substitution rate usually means. This
 * constant is read at exactly one place, `avgTer ?? DEFAULT_TER_PCT`, and `avgTer` is
 * null only when the lines that declare a TER add up to no value at all: either none
 * declares one, or the only ones that do have no price or are worth zero. The moment
 * one priced line declares a rate, the projection runs at the value-weighted average
 * of the lines that declare one and multiplies every invested euro by it, including
 * the euros sitting on lines that declare nothing. A reader holding 10 000 at 0.10 %
 * and 30 000 with no TER entered is projected at 0.10 % over the whole 40 000, not at
 * 0.10 % on one line and 0.20 % on the other, so a single cheap line pulls the
 * projection of an entire undeclared portfolio down with it.
 *
 * The web copy branches on the same condition and says the same thing: fees.json's
 * kpi.projectedNoteDefault ("Aucun frais courant saisi", no ongoing charge entered at
 * all) is what the reader sees when avgTer is null, and kpi.projectedNote ("aux frais
 * courants moyens") when it is not. The Analyse tab of the accounts screen says it in
 * its own words, off the same null.
 */
const DEFAULT_TER_PCT = 0.2;

/** How far ahead the cost of ongoing charges is carried. */
const PROJECTION_YEARS = 20;

/**
 * The line kinds an ongoing charge and a sector breakdown can be read off.
 *
 * A crypto line has neither: no fund charges an annual percentage for holding bitcoin,
 * and a coin sits in no sector. It is left out of both readings rather than counted as
 * a zero, which would put a portfolio's average charge below what it really pays.
 */
export const INVESTED_KINDS = ['etf', 'fund', 'stock'];

/** One line the projection weighs: what it is worth, and what it declares it costs. */
export interface RatedLine {
  /** EUR, or null when the line has no known price. It is then outside the base. */
  value: number | null;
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
   * The same cost accumulating, one point per year from 0 to `years`.
   *
   * Its last point is `projected.amount` by construction rather than by coincidence: a
   * curve drawn from its own second formula is how a chart comes to end somewhere other
   * than the figure printed above it.
   */
  costCurve: { year: number; cost: number }[];
}

/**
 * The cost of ongoing charges, projected: one rule, read by everything that shows it.
 *
 * The fees page states it for the whole portfolio; the Analyse tab of the accounts
 * screen states it for one category and for one account. Written twice, the two would
 * answer differently about the same euros the first time either was corrected, and a
 * reader stepping from one screen to the other has no way of telling which of the two
 * figures is the one to act on.
 *
 * It guesses one thing and it is the whole point of the projection rather than an
 * oversight: today's value is held flat for `PROJECTION_YEARS` and multiplied by a rate
 * that is either the value-weighted average TER or, when nothing declares one,
 * DEFAULT_TER_PCT. That rate is applied to lines declaring no TER as well, and lines
 * with no price are outside the base entirely. It is an order of magnitude, not a total
 * anyone will pay.
 *
 * The rate the projection runs at is the unrounded average; only what is shown is
 * rounded. Rounding first and then multiplying by twenty is how a projection comes to
 * disagree with the rate printed beside it.
 */
export function projectOngoingCharges(lines: RatedLine[]): OngoingCharges {
  let investedValue = new Decimal(0);
  let ratedValue = new Decimal(0);
  let ratedAnnual = new Decimal(0);

  for (const line of lines) {
    // A line with no price adds nothing to the invested base and no annual cost:
    // counting it as zero would quietly lower the average TER.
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
      amount: round2(annual.mul(PROJECTION_YEARS).toNumber()),
    },
    costCurve: Array.from({ length: PROJECTION_YEARS + 1 }, (_, year) => ({
      year,
      cost: round2(annual.mul(year).toNumber()),
    })),
  };
}
