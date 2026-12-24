import { describe, it, expect } from 'vitest';
import { AnalyticsService } from './analytics.service';
import { ttwrSpanDays } from './perf-math';
import { emptyDatabase } from '../common/test-db';

/**
 * The two conventions the performance page rests on, each recomputed by hand next to
 * the assertion.
 *
 * Both figures are re-derivable from a real history by a path that shares no code with
 * this service (the month-end invested values and the dated flows pulled straight out of
 * the tables in SQL, the returns and the rate solved again in a second language, the IRR
 * by Newton with an analytic derivative rather than by bisection). Two of the conventions
 * decide the returns rather than the rate:
 *
 *   1. A flow must not be weighed at half a month whatever day it was paid in. On a book
 *      being built, where the starting value is small and the flow is large, that halves a
 *      denominator that has nothing else in it. Four points of cumulated return.
 *   2. The chain must not be annualized over its NUMBER of returns rather than over the
 *      time it spans, or a running last month counts as a whole one and a dropped month
 *      removes time the reader lived through.
 *
 * A third case moves no figure on real data and is a trap rather than a defect: the IRR
 * walking the stored points instead of the calendar compresses every flow after a month
 * with no point by one month, and a flow paid in such a month vanishes from the rate
 * entirely.
 */

/** The reader `u`, one line `a1` held on the PEA `acc`, these points and these flows. */
async function makeSvc(snapshots: ReturnType<typeof snap>[], trades: ReturnType<typeof flow>[]) {
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'u', email: 'u@example.test', username: 'u', passwordHash: 'x' }]);
  await seed('Account', [{ id: 'acc', userId: 'u', name: 'PEA', type: 'pea' }]);
  await seed('Asset', [{ id: 'a1', userId: 'u', kind: 'etf', name: 'World' }]);
  await seed('Holding', [{ accountId: 'acc', assetId: 'a1', quantity: '1' }]);
  // The one line of this fixture is quoted, so the money-in describes it (see
  // `accounts/counted-cost.ts`): a line nothing quotes weighs zero in the value and
  // its cost is left out with it, which is not what any convention here is about.
  await seed('PriceHistory', [
    { assetId: 'a1', date: new Date('2025-01-31T00:00:00.000Z'), price: '100', currency: 'EUR' },
  ]);
  await seed(
    'NetWorthSnapshot',
    snapshots.map((s) => ({ userId: 'u', ...s })),
  );
  await seed(
    'Trade',
    trades.map((t) => ({ userId: 'u', ...t })),
  );
  return new AnalyticsService(db);
}

const snap = (date: string, invested: number) => ({
  date: new Date(`${date}T00:00:00.000Z`),
  gross: String(invested),
  net: String(invested),
  liabilities: '0',
  breakdown: { byCat: { investissement: invested.toFixed(2) } },
});

const flow = (date: string, amount: number) => ({
  accountId: 'acc',
  assetId: 'a1',
  date: new Date(`${date}T00:00:00.000Z`),
  side: amount < 0 ? 'sell' : 'buy',
  quantity: '1',
  unitPrice: String(Math.abs(amount)),
  amount: String(Math.abs(amount)),
  fee: null,
});

describe('the weight a monthly return gives a flow', () => {
  it('weighs a flow by the days it stays invested, not by half the month', async () => {
    // Same portfolio twice, same value at both ends, same money in: only the day the
    // money arrives differs. A month is 30 days here, the value goes 1000 -> 2100 and
    // 1000 comes in.
    const early = await makeSvc(
      [snap('2025-03-31', 1000), snap('2025-04-30', 2100)],
      [flow('2025-03-01', 1000), flow('2025-04-01', 1000)],
    );
    const rEarly = (await early.performance('u')).monthly.find((m) => m.year === 2025)!.values[3];
    const late = await makeSvc(
      [snap('2025-03-31', 1000), snap('2025-04-30', 2100)],
      [flow('2025-03-01', 1000), flow('2025-04-25', 1000)],
    );
    const rLate = (await late.performance('u')).monthly.find((m) => m.year === 2025)!.values[3];

    // Paid in on the 1st: it works 29 of the 30 days, so it weighs 29/30 of itself.
    // (2100 - 1000 - 1000) / (1000 + 966.67) = 100/1966.67 = 5.08%.
    expect(rEarly).toBeCloseTo(5.08, 2);
    // Paid in on the 25th: 5 days of 30, so 1000 x 5/30 = 166.67.
    // (2100 - 1000 - 1000) / (1000 + 166.67) = 100/1166.67 = 8.57%.
    expect(rLate).toBeCloseTo(8.57, 2);
    // Half the month for both is the answer to neither: 100/1500 = 6.67%, between the
    // two, and right for a flow paid on the 15th alone.
    expect(rEarly).not.toBeCloseTo(6.67, 1);
    expect(rLate).not.toBeCloseTo(6.67, 1);
  });

  it('does not lend a book created from nothing half a month of capital', async () => {
    // The month a portfolio comes into being: no value before it, one purchase on the
    // 21st, worth 1010 on the 31st. The money was at risk 10 days out of 31.
    const svc = await makeSvc(
      [snap('2025-06-30', 0), snap('2025-07-31', 1010)],
      [flow('2025-07-21', 1000)],
    );
    const res = await svc.performance('u');

    // 10 / (1000 x 10/31) = 10/322.58 = 3.10%.
    expect(res.monthly.find((m) => m.year === 2025)!.values[6]).toBeCloseTo(3.1, 2);
    // Halving the flow instead answered 10/500 = 2.00%, a third less, and on a
    // real history four such months carry the whole gap between the two chains.
    expect(res.monthly.find((m) => m.year === 2025)!.values[6]).not.toBeCloseTo(2.0, 1);
  });
});

describe('the period a chained return is annualized over', () => {
  it('annualizes over the days the chain spans, not over its number of returns', async () => {
    // Jan 31 -> Mar 31 is 59 days, and two returns are chained over it: +6.83% then
    // +9.52%, so 17.00% cumulated.
    const svc = await makeSvc(
      [snap('2025-01-31', 1000), snap('2025-02-28', 2100), snap('2025-03-31', 2300)],
      [flow('2025-01-15', 1000), flow('2025-02-15', 1000)],
    );
    const res = await svc.performance('u');

    // 1.1700 ^ (365/59) - 1 = 164.18%.
    expect(res.summary.ttwr).toBeCloseTo(164.18, 1);
    // Counting the returns instead answered 1.1700 ^ (12/2) - 1 = 156.56%: two returns
    // read as two whole months, when the second one ends the day it was measured.
    expect(res.summary.ttwr).not.toBeCloseTo(156.56, 1);
  });

  it('keeps a month whose return had to be dropped inside the period', async () => {
    // A book sold to nothing in March, empty through April, bought again in May. April
    // has no capital at risk, so it has no return: null, and the index carries forward.
    // What it does have is thirty days of the reader's life.
    const svc = await makeSvc(
      [
        snap('2025-01-31', 1000),
        snap('2025-02-28', 1100),
        snap('2025-03-31', 0),
        snap('2025-04-30', 0),
        snap('2025-05-31', 500),
        snap('2025-06-30', 550),
      ],
      [flow('2025-01-01', 1000), flow('2025-03-31', -1100), flow('2025-05-01', 500)],
    );
    const res = await svc.performance('u');

    const row = res.monthly.find((m) => m.year === 2025)!;
    expect(row.values[3]).toBeNull(); // April: denominator at zero, no return
    expect(row.values[1]).toBeCloseTo(10, 6); // Feb: 100/1000
    expect(row.values[5]).toBeCloseTo(10, 6); // Jun: 50/500
    // Four returns chained for a cumulated 21%, over Jan 31 -> Jun 30 = 150 days.
    // 1.21 ^ (365/150) - 1 = 59.02%.
    expect(res.summary.ttwr).toBeCloseTo(59.02, 1);
    // Counting the four instead answered 1.21 ^ (12/4) - 1 = 77.16%: the empty month
    // was taken out of the calendar as well as out of the chain.
    expect(res.summary.ttwr!).toBeLessThan(77.16);
  });

  it('measures the span from the point the first return is taken from', () => {
    const months = [
      { date: new Date('2025-01-31T00:00:00.000Z') },
      { date: new Date('2025-02-28T00:00:00.000Z') },
      { date: new Date('2025-03-31T00:00:00.000Z') },
      { date: new Date('2025-04-30T00:00:00.000Z') },
    ];
    // A return of index i compares month i to month i-1, so the clock starts at i-1.
    expect(ttwrSpanDays(months, [null, 0.1, 0.1, 0.1])).toBe(89); // Jan 31 -> Apr 30
    expect(ttwrSpanDays(months, [null, null, 0.1, 0.1])).toBe(61); // Feb 28 -> Apr 30
    // A null at the end stops the clock: nothing was chained past it.
    expect(ttwrSpanDays(months, [null, 0.1, 0.1, null])).toBe(59); // Jan 31 -> Mar 31
    // A null inside stays inside.
    expect(ttwrSpanDays(months, [null, 0.1, null, 0.1])).toBe(89);
    // Nothing chained is no elapsed time, and no elapsed time is no rate rather than a
    // rate of zero.
    expect(ttwrSpanDays(months, [null, null, null, null])).toBeNull();
    expect(ttwrSpanDays([], [])).toBeNull();
  });
});

describe('what the time-weighted return is supposed to be blind to', () => {
  // A market that returns exactly 10 % a month, and money paid in and taken out at the
  // very end of a month, so the next month starts with it already in the value. The
  // chained return then has to be the market's and nothing else: that is the whole
  // promise of a time-weighted return, and it is checked by making the schedule of the
  // money as different as two schedules can be while the market stays the same.
  const market = async (flows: [string, number][], values: number[]) =>
    (
      await makeSvc(
        ['2025-01-31', '2025-02-28', '2025-03-31', '2025-04-30', '2025-05-31', '2025-06-30'].map(
          (d, i) => snap(d, values[i]!),
        ),
        flows.map(([d, a]) => flow(d, a)),
      )
    ).performance('u');

  it('returns the market and not the schedule of the money', async () => {
    const a = await market(
      [
        ['2025-01-31', 1000],
        ['2025-03-31', 5000],
        ['2025-05-31', -2000],
      ],
      [1000, 1100, 6210, 6831, 5514.1, 6065.51],
    );
    const b = await market(
      [
        ['2025-01-31', 500],
        ['2025-03-31', 20000],
        ['2025-05-31', -10000.05],
      ],
      [500, 550, 20605, 22665.5, 14932, 16425.2],
    );

    // Five months at 10 %: 1.1^5 - 1 = 61.05 % cumulated, over Jan 31 -> Jun 30 = 150
    // days, so 1.6105 ^ (365/150) - 1 = 218.87 % a year.
    expect(a.summary.ttwr).toBeCloseTo(218.87, 1);
    // Twenty times the money in, five times the money out, same answer to the cent.
    expect(b.summary.ttwr).toBe(a.summary.ttwr);
    // Every month reads its 10 % on its own, which is what makes the chain the market's.
    for (const row of [a, b]) {
      const values = row.monthly.find((m) => m.year === 2025)!.values;
      for (const month of [1, 2, 3, 4, 5]) expect(values[month]).toBeCloseTo(10, 6);
    }
    // The money-weighted rate lands on the same figure here, and that is not the same
    // statement: a market that returns the same thing every month leaves no schedule
    // able to do better or worse than it. 1.1^12 - 1 = 213.84 % a year.
    expect(a.summary.tri).toBeCloseTo(213.84, 1);
    expect(b.summary.tri).toBe(a.summary.tri);
  });
});

describe('the grid the money-weighted rate is discounted on', () => {
  it('discounts on the calendar, so a month with no stored point costs nothing', async () => {
    // Three payments of 1000, one a month, and a book worth 3200 at the end. March has
    // no stored point at all, which is the state a history with a hole is in.
    const svc = await makeSvc(
      [snap('2025-01-31', 1000), snap('2025-02-28', 2000), snap('2025-04-30', 3200)],
      [flow('2025-01-01', 1000), flow('2025-02-01', 1000), flow('2025-03-01', 1000)],
    );
    const res = await svc.performance('u');

    expect(res.summary.contributionsNet).toBe(3000);
    // -1000 -1000/(1+i) -1000/(1+i)^2 + 3200/(1+i)^3 = 0 gives i = 3.26%/month, 46.99%
    // a year.
    expect(res.summary.tri).toBeCloseTo(46.99, 1);
    // Walking the stored points answered 3813%: March's 1000 was never paid in at all,
    // and the terminal value was discounted over two months instead of three.
    expect(res.summary.tri!).toBeLessThan(100);
  });
});
