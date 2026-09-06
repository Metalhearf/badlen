import { describe, expect, it } from 'vitest';
import { SMIC_NET_MONTHLY } from './insights.service';

/**
 * A test that goes red because time passed, and that is what it is for.
 *
 * The "1 year change" card says a gain is worth so many months of net SMIC. Nothing in a
 * compiler, a type or any other test can tell whether the denominator is this year's
 * figure: it is a plain number, it always divides, and the answer is always plausible. It
 * had in fact been the 1 November 2024 figure sitting under a comment that said "2026".
 *
 * The SMIC is raised every 1 January and again, automatically, whenever the price index
 * of the lowest-income fifth of households gains 2 % since the last raise -- twice in
 * 2026 alone. Eighteen months is therefore already generous: a figure that old has been
 * passed by at least one raise and probably two.
 *
 * The way out of a red run here is to look the figure up, put the new one and its date in
 * `SMIC_NET_MONTHLY`, and name the text that set it. Raising the bound instead is
 * deciding that the card may quote a stale figure, which is a decision and should look
 * like one.
 */
const MAX_AGE_MONTHS = 18;

function monthsSince(day: string, now: Date): number {
  const from = new Date(`${day}T00:00:00Z`);
  const months =
    (now.getUTCFullYear() - from.getUTCFullYear()) * 12 + (now.getUTCMonth() - from.getUTCMonth());
  return now.getUTCDate() < from.getUTCDate() ? months - 1 : months;
}

describe('the net SMIC the year-change card divides by', () => {
  it('carries the day it took effect and the text that set it', () => {
    expect(SMIC_NET_MONTHLY.since).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(Date.parse(SMIC_NET_MONTHLY.since))).toBe(false);
    expect(SMIC_NET_MONTHLY.source.length).toBeGreaterThan(10);
    expect(SMIC_NET_MONTHLY.amount).toBeGreaterThan(0);
  });

  it('is not older than the raise that has certainly happened since', () => {
    const age = monthsSince(SMIC_NET_MONTHLY.since, new Date());
    expect(
      age,
      `SMIC_NET_MONTHLY took effect on ${SMIC_NET_MONTHLY.since}, ${age} months ago. ` +
        `Look the current net monthly SMIC up, put it and its effective date in ` +
        `insights.service.ts, and name the arrêté or décret that set it.`,
    ).toBeLessThan(MAX_AGE_MONTHS);
  });

  /** The reading above, checked on dates rather than trusted. */
  it('counts whole elapsed months, so a raise on the 30th does not age a day early', () => {
    expect(monthsSince('2026-06-01', new Date('2027-05-31T00:00:00Z'))).toBe(11);
    expect(monthsSince('2026-06-01', new Date('2027-06-01T00:00:00Z'))).toBe(12);
    expect(monthsSince('2026-06-30', new Date('2027-06-29T00:00:00Z'))).toBe(11);
  });
});
