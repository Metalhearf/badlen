import { describe, expect, it } from 'vitest';
import { PAYROLL_RATES } from './payroll.js';

/**
 * A test that goes red because time passed, like `smic-freshness.test.ts`: the benchmark
 * suite checks the arithmetic, not the calendar.
 *
 * Fourteen months: not twelve, since a January schedule takes weeks to be published in
 * full; not the SMIC's eighteen, since the PASS is set by arrêté every December.
 *
 * The way out is the new schedule (the Urssaf's barème, the year's *Chiffr'Agirc-Arrco*,
 * the arrêté fixing the PASS) in `payroll.ts` with its new `since`, and the benchmark
 * cases re-read. Raising the bound would print a stale payslip as this year's.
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

  /** A 1 January schedule, every year. */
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

  it('counts whole elapsed months, so a schedule does not age a day early', () => {
    expect(monthsSince('2026-01-01', new Date('2026-12-31T00:00:00Z'))).toBe(11);
    expect(monthsSince('2026-01-01', new Date('2027-01-01T00:00:00Z'))).toBe(12);
    expect(monthsSince('2026-01-31', new Date('2027-01-30T00:00:00Z'))).toBe(11);
  });
});
