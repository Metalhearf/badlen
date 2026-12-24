import { describe, it, expect } from 'vitest';
import { Decimal } from 'decimal.js';
import { emptyDatabase } from '../common/test-db';
import { AnalyticsService, monthsToReach } from './analytics.service';

/**
 * The month a milestone is dated, and the ceiling that keeps it inside a Date.
 *
 * Both figures below were first found outside this repository, on a copy of a real book:
 * the ladder recomputed from the last stored net worth in fifty-digit Decimal, and every
 * projected date compared against the service's answer at eight different rates. The
 * dates agreed on eighty of eighty comparisons once the rounding was settled, and it
 * was the rounding that had to be settled, because the two halves of one column were
 * answering two different questions:
 *
 *   1. `reached` is the FIRST month the history stood at or above the rung, while
 *      `projected` was the month NEAREST the crossing. Roughly half the unreached rungs
 *      were therefore dated a month before the model puts the reader on them. On the
 *      ladder measured, two of five were, understated by 618 and 324 euros.
 *   2. A rate a hair above zero sent the logarithm to a hundred and sixty million years,
 *      which `Date.UTC` cannot hold: `toISOString` threw and GET /analytics answered 500
 *      for the whole page. Measured against the real book with `?rate=0.000001`.
 */

async function makeSvc(nets: { date: string; net: number }[]) {
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'u', email: 'u@example.test', username: 'u', passwordHash: 'x' }]);
  await seed(
    'NetWorthSnapshot',
    nets.map((n) => ({
      userId: 'u',
      date: new Date(`${n.date}T00:00:00.000Z`),
      gross: n.net.toFixed(2),
      net: n.net.toFixed(2),
      liabilities: '0',
      breakdown: { byCat: { investissement: n.net.toFixed(2) } },
    })),
  );
  return new AnalyticsService(db);
}

const d = (v: number) => new Decimal(v);

describe('the month a rung is dated', () => {
  it('names the first month at or above the rung, not the nearest one', () => {
    // 100 000 at 5 %/year reaches 200 000 in ln(2)/ln(1,05) = 14,206699 years, which is
    // 170,4804 months. The nearest month is 170, and at 170 months the same model puts
    // the reader at 100 000 x 1,05^(170/12) = 199 609,74: below the rung it is dating.
    // The first month at or above is 171, worth 200 422,98.
    expect(monthsToReach(d(100_000), d(200_000), 5)).toBe(171);
  });

  it('does not round a rung up a month when it lands exactly on one', () => {
    // Doubling at 100 %/year is one year to the digit: 12 months, not 13. The ceiling is
    // taken on the figure rounded to six decimals for this, because a logarithm one unit
    // in the last place over an integer would otherwise cost a whole month.
    expect(monthsToReach(d(100_000), d(200_000), 100)).toBe(12);
  });

  it('agrees with the other half of its own column: at or above, both sides', () => {
    // 150 000 is 99,7246 months away, so nearest and first-at-or-above are both 100.
    // The case is here to show the change moves only the months it has to.
    expect(monthsToReach(d(100_000), d(150_000), 5)).toBe(100);
  });

  it('has nothing to say without a positive net worth or a positive rate', () => {
    expect(monthsToReach(d(0), d(200_000), 5)).toBeNull();
    expect(monthsToReach(d(-1200), d(200_000), 5)).toBeNull();
    expect(monthsToReach(d(100_000), d(200_000), 0)).toBeNull();
    expect(monthsToReach(d(100_000), d(200_000), -3)).toBeNull();
  });

  it('refuses a date a Date cannot hold rather than throwing on the whole page', () => {
    // 165 370 522 years at this rate. Unguarded, the arithmetic hands Date.UTC
    // 1 984 446 274 months, and the invalid date it builds throws on toISOString.
    expect(monthsToReach(d(191_339), d(1_000_000), 0.000001)).toBeNull();
    // A thousand years is the ceiling, and a projection just inside it still gets a date.
    expect(monthsToReach(d(100_000), d(200_000), 0.07)).toBe(11_887);
    expect(monthsToReach(d(100_000), d(200_000), 0.069)).toBeNull();
  });
});

describe('the ladder as the page receives it', () => {
  const history = [
    { date: '2026-06-30', net: 90_000 },
    { date: '2026-08-31', net: 100_000 },
  ];

  it('dates the unreached rungs on the month they are crossed', async () => {
    const res = await (await makeSvc(history)).build('u', 5);
    const at = (t: number) => res.milestones.find((m) => m.threshold === t)!;
    expect(at(77_900).reached).toBe('2026-06');
    // 148 100 is ln(1,481)/ln(1,05) = 96,5894 months from August 2026, so the 97th:
    // September 2034. Nearest and first-at-or-above agree here, and the case is in to
    // show the rule moves only the months it has to.
    expect(at(148_100).projected).toBe('2034-09');
    // The million is 566,3236 months away. The nearest is 566, where the same model puts
    // the reader at 998 685,18, and the first month at or above is 567, worth
    // 1 002 753,95, so November 2073 and not the October the nearest month names.
    expect(at(1_000_000).projected).toBe('2073-11');
  });

  it('answers the page instead of failing on a rate a hair above zero', async () => {
    const res = await (await makeSvc(history)).build('u', 0.000001);
    expect(res.milestones).toHaveLength(10);
    expect(
      res.milestones.filter((m) => m.reached === null).every((m) => m.projected === null),
    ).toBe(true);
  });
});
