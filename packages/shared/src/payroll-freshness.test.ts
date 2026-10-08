import { describe, expect, it } from 'vitest';
import { PAYROLL_RATES } from './payroll.js';

/**
 * A test that goes red because time passed, and that is what it is for.
 *
 * The same guard `smic-freshness.test.ts` puts on the net SMIC, for the same reason and
 * with a tighter bound. Every rate in `PAYROLL_RATES` is a plain number: it always
 * multiplies, the answer is always plausible, and nothing in a compiler, a type or the
 * benchmark suite beside this one can tell this year's schedule from last year's. That
 * suite pins the figures the Urssaf published on the day they were read, so it stays green
 * on a stale schedule — it is checking the arithmetic, not the calendar. This file is the
 * calendar.
 *
 * Fourteen months, and the two bounds it sits between are both deliberate:
 *
 * - not twelve, because a January schedule takes a few weeks to be published in full and a
 *   test that reddens on 1 January every year is a test people learn to raise rather than
 *   to read;
 * - not the SMIC's eighteen, because payroll moves every single year without exception.
 *   The SMIC can go eighteen months between raises; the PASS cannot, it is set by arrêté
 *   each December.
 *
 * The way out of a red run is to look the new schedule up — the Urssaf's barème, the
 * federation's *Chiffr'Agirc-Arrco* for the year, the arrêté that fixes the PASS — put the
 * figures and the new `since` in `payroll.ts`, and re-read the four benchmark cases from
 * the Urssaf's model so `payroll.test.ts` carries the new year's answers. Raising the bound
 * instead is deciding that the screen may print a stale year's payslip under a note saying
 * it is this year's, which is a decision and should look like one.
 */
const MAX_AGE_MONTHS = 14;

function monthsSince(day: string, now: Date): number {
  const from = new Date(`${day}T00:00:00Z`);
  const months =
    (now.getUTCFullYear() - from.getUTCFullYear()) * 12 + (now.getUTCMonth() - from.getUTCMonth());
  return now.getUTCDate() < from.getUTCDate() ? months - 1 : months;
}

describe('the payroll schedule the gross-to-net calculator reads', () => {
  it('carries the day it took effect, as a value', () => {
    expect(PAYROLL_RATES.since).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(Date.parse(PAYROLL_RATES.since))).toBe(false);
  });

  /** It is a 1 January schedule, every year. A `since` on another day is a mistake. */
  it('took effect on a first of January', () => {
    expect(PAYROLL_RATES.since.slice(4)).toBe('-01-01');
  });

  it('is not older than the January that has certainly happened since', () => {
    const age = monthsSince(PAYROLL_RATES.since, new Date());
    expect(
      age,
      `PAYROLL_RATES took effect on ${PAYROLL_RATES.since}, ${age} months ago, and payroll ` +
        `rates move every 1 January. Look up the current barème (Urssaf), the year's ` +
        `Chiffr'Agirc-Arrco and the arrêté fixing the PASS, put them and the new "since" in ` +
        `packages/shared/src/payroll.ts, then re-read the benchmark cases from ` +
        `https://mon-entreprise.urssaf.fr/api/v1/evaluate so payroll.test.ts pins the new ` +
        `year's answers.`,
    ).toBeLessThan(MAX_AGE_MONTHS);
  });

  /** The reading above, checked on dates rather than trusted. */
  it('counts whole elapsed months, so a schedule does not age a day early', () => {
    expect(monthsSince('2026-01-01', new Date('2026-12-31T00:00:00Z'))).toBe(11);
    expect(monthsSince('2026-01-01', new Date('2027-01-01T00:00:00Z'))).toBe(12);
    expect(monthsSince('2026-01-31', new Date('2027-01-30T00:00:00Z'))).toBe(11);
  });
});
