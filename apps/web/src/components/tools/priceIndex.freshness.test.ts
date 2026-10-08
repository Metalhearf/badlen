import { describe, expect, it } from 'vitest';
import { PRICE_INDEX } from './priceIndex';

/**
 * A test that goes red because time passed, and that is what it is for.
 *
 * The salary simulator deflates with an index that ships in the repository, so nothing at
 * runtime can notice it has stopped being current: every ratio still divides and every
 * answer is still plausible. What drifts is the month the screen says the figures stop at,
 * and a reader comparing a four-month-old answer with the news is being quietly misserved.
 *
 * Four months, and here is the reading. The index for month M is final around the 15th of
 * M+1, so the most recent value possible is always a month and a half old. Two months
 * behind is ordinary. Three is a refresh that was skipped. Four goes red before a reader
 * can be served a whole quarter late.
 *
 * The way out of a red run is `pnpm price-index`, which refetches from Insee and rewrites
 * `priceIndex.ts`; `pnpm price-index:check` is the same read with no write, and is what a
 * scheduled job runs monthly. Raising the bound instead is deciding the tool may quote a
 * stale index, which is a decision and should look like one.
 *
 * Unlike the SMIC the insights card divides by, this staleness is visible to the reader:
 * the screen prints the last month it knows. This test does not guard against a lie, it
 * stops the drift.
 */
const MAX_AGE_MONTHS = 4;

/** Whole elapsed months between a `YYYY-MM` and a date, the month itself not counted. */
function monthsSince(month: string, now: Date): number {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return (now.getUTCFullYear() - year) * 12 + (now.getUTCMonth() + 1 - m);
}

describe('the price index the salary simulator deflates with', () => {
  it('names its source, its series and the day the publisher last updated it', () => {
    expect(PRICE_INDEX.source).toBe('Insee');
    expect(PRICE_INDEX.seriesId).toMatch(/^\d+$/);
    expect(PRICE_INDEX.publishedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(PRICE_INDEX.title).toContain('Base 2025');
  });

  it('carries one value per month from the first to the last, with no hole', () => {
    const [firstYear, firstMonth] = PRICE_INDEX.firstMonth.split('-').map(Number) as [
      number,
      number,
    ];
    const [lastYear, lastMonth] = PRICE_INDEX.lastMonth.split('-').map(Number) as [number, number];
    const months = (lastYear - firstYear) * 12 + (lastMonth - firstMonth) + 1;
    expect(PRICE_INDEX.values).toHaveLength(months);
    expect(PRICE_INDEX.values.every((v) => v > 0)).toBe(true);
  });

  it('is not so old that a reader could be served a quarter behind', () => {
    const age = monthsSince(PRICE_INDEX.lastMonth, new Date());
    expect(
      age,
      `the embedded index stops at ${PRICE_INDEX.lastMonth}, ${age} months ago. ` +
        `Run \`pnpm price-index\` to refetch it from Insee and commit the file it writes.`,
    ).toBeLessThan(MAX_AGE_MONTHS);
  });

  /** The reading above, checked on dates rather than trusted. */
  it('counts whole months, so a December series is one month old in January', () => {
    expect(monthsSince('2026-08', new Date('2026-09-01T00:00:00Z'))).toBe(1);
    expect(monthsSince('2026-08', new Date('2026-09-30T23:59:00Z'))).toBe(1);
    expect(monthsSince('2026-12', new Date('2027-01-05T00:00:00Z'))).toBe(1);
    expect(monthsSince('2026-08', new Date('2026-08-31T00:00:00Z'))).toBe(0);
  });
});
