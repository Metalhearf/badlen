import { describe, it, expect } from 'vitest';
import { AnalyticsService } from './analytics.service';
import { trailingMonthIsPartial } from './perf-math';
import { emptyDatabase } from '../common/test-db';

/**
 * The measures derived from the chained monthly returns: the volatility, the Sharpe, the
 * year of the monthly grid, and the fall below the running peak.
 *
 * Every figure below is recomputable outside this repository, on a copy of a real book:
 * the month-end invested values and the dated flows pulled out of the tables in SQL, the
 * deviations, the products and the two drawdown series rebuilt in a second language at
 * fifty digits. Three conventions are what these cases hold, and each of them is a way
 * the arithmetic goes quietly wrong:
 *
 *   1. The volatility must not scale a part of a month by the square root of twelve as
 *      though it were a whole one. The last sampled point is today, so on every day of
 *      the month but the last the deviation is measured over a set of long observations
 *      with one short one thrown in, which always lowers it.
 *   2. The year of the monthly grid must not compound the cells, which are rounded to a
 *      hundredth of a point for display, but the returns those cells stand for.
 *   3. The Sharpe must not divide a return already cut to two decimals by a volatility
 *      that is not, or the numerator carries a rounding the denominator does not.
 *
 * And a fourth no real book can show, because neither of the two was ever under water: a
 * drawdown answering 0 % while the running peak is not positive is a ratio that does not
 * exist printed as "at your high".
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

/** A month-end point: the whole net worth is the invested bucket unless said otherwise. */
const snap = (date: string, invested: number, net = invested) => ({
  date: new Date(`${date}T00:00:00.000Z`),
  gross: String(net),
  net: String(net),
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

const at = (date: string) => ({ date: new Date(`${date}T00:00:00.000Z`) });

describe('which months the volatility is allowed to measure', () => {
  // Four whole months of +10 %, -10 %, +10 %, -10 %, which is a deviation anyone can
  // check: the mean is zero, so the sample variance is 4 x 0.01 / 3 and the annualized
  // figure is sqrt(0.04 x 12 / 3) = 0.4, exactly 40.00 %.
  const wholeYear = [
    snap('2024-12-31', 100000),
    snap('2025-01-31', 110000),
    snap('2025-02-28', 99000),
    snap('2025-03-31', 108900),
    snap('2025-04-30', 98010),
  ];
  const opening = [flow('2024-12-02', 100000)];

  it('measures the deviation over whole months and leaves the running one out', async () => {
    // The same book read on the 15th of May, the value unchanged since April: the fifth
    // observation is fifteen days of flat market, not a month of it.
    const running = await makeSvc([...wholeYear, snap('2025-05-15', 98010)], opening);
    expect((await running.performance('u')).summary.volatility).toBe(40);

    const closed = await makeSvc(wholeYear, opening);
    expect((await closed.performance('u')).summary.volatility).toBe(40);
  });

  it('does not let a part of a month lower the deviation', async () => {
    const running = await makeSvc([...wholeYear, snap('2025-05-15', 98010)], opening);

    // Counting that fifteen-day zero as a fifth monthly observation gives a mean of zero
    // over five points, a variance of 0.04/4 and sqrt(0.01 x 12) = 0.3464: 34.64 %,
    // thirteen percent below the truth, and it would read that way every day of every
    // month but the last. On the author's own book the same slip read 13.35 for 13.52.
    expect((await running.performance('u')).summary.volatility).not.toBe(34.64);
  });

  it('takes the running month in once it has closed', async () => {
    // May ends flat, and now it is a month: five observations, 34.64 %.
    const closed = await makeSvc([...wholeYear, snap('2025-05-31', 98010)], opening);

    expect((await closed.performance('u')).summary.volatility).toBe(34.64);
  });

  it('asks whether a month elapsed, not what day of the month it is', () => {
    // A live book, read on the 17th: the trailing return is seventeen days.
    expect(trailingMonthIsPartial([at('2026-07-31'), at('2026-08-17')])).toBe(true);
    // The same book on the last day of the month: a whole one.
    expect(trailingMonthIsPartial([at('2026-07-31'), at('2026-08-31')])).toBe(false);
    // A history stored on month starts, which is the shape of the demonstration seed:
    // the 1st closes a whole month of the 1st before it, and asking for a month end
    // would have thrown away every one of its observations.
    expect(trailingMonthIsPartial([at('2026-07-01'), at('2026-08-01')])).toBe(false);
    // The day is clamped to the length of the month it lands in, or a 31st would call
    // the 28 February after it a part of a month when it is a whole one.
    expect(trailingMonthIsPartial([at('2026-01-31'), at('2026-02-28')])).toBe(false);
    expect(trailingMonthIsPartial([at('2026-01-31'), at('2026-02-27')])).toBe(true);
    // Nothing to compare a last point to.
    expect(trailingMonthIsPartial([at('2026-08-17')])).toBe(false);
    expect(trailingMonthIsPartial([])).toBe(false);
  });
});

describe('what the year of the monthly grid compounds', () => {
  it('compounds the returns and not the cells that display them', async () => {
    // Twelve months at 1.0049 % each, which every cell shows as 1,00 %. The value goes
    // from 100000.00 to 112748.12 with nothing paid in after December, so the year
    // returned 12748.12 / 100000 = 12.74812 %, and that is a figure the reader can check
    // against the two ends of their own history.
    const values = [
      100000.0, 101004.9, 102019.9, 103045.1, 104080.6, 105126.51, 106182.93, 107249.96, 108327.71,
      109416.3, 110515.82, 111626.39, 112748.12,
    ];
    const dates = [
      '2024-12-31',
      '2025-01-31',
      '2025-02-28',
      '2025-03-31',
      '2025-04-30',
      '2025-05-31',
      '2025-06-30',
      '2025-07-31',
      '2025-08-31',
      '2025-09-30',
      '2025-10-31',
      '2025-11-30',
      '2025-12-31',
    ];
    const svc = await makeSvc(
      dates.map((d, i) => snap(d, values[i]!)),
      [flow('2024-12-02', 100000)],
    );
    const row = (await svc.performance('u')).monthly.find((m) => m.year === 2025)!;

    expect(row.values).toEqual(Array<number>(12).fill(1));
    expect(row.annual).toBe(12.75);

    // Compounding the cells instead loses 0.0049 point twelve times over and answers
    // 12.68 %, seven hundredths short of a year the reader can subtract by hand. The
    // gap is the whole reason the raw returns are kept beside the grid.
    const fromCells = row.values
      .filter((v): v is number => v !== null)
      .reduce((prod, v) => prod * (1 + v / 100), 1);
    expect(Math.round((fromCells - 1) * 10000) / 100).toBe(12.68);
  });
});

describe('which return the Sharpe divides', () => {
  it('divides the return as it was computed, not as it is printed', async () => {
    // Two whole months, -3.00 % then +3.334020 %, over 2024-12-31 -> 2025-02-28, which
    // is 59 days. The deviation of the two comes to 15.515119 % a year, and the chain
    // cumulates to 0.234020 %, annualized 1.456440 %.
    const svc = await makeSvc(
      [snap('2024-12-31', 100000), snap('2025-01-31', 97000), snap('2025-02-28', 100234)],
      [flow('2024-12-02', 100000)],
    );
    const { summary } = await svc.performance('u');

    expect(summary.volatility).toBe(15.52);
    expect(summary.ttwr).toBe(1.46);
    // (1.456440 - 2) / 15.515119 = -0.035027.
    expect(summary.sharpe).toBe(-0.04);
    // Feeding the printed 1.46 back in gives (1.46 - 2) / 15.515119 = -0.034803, which
    // is -0.03: a hundredth of a point of return, thrown away by the display, moving the
    // ratio by a hundredth. Nothing on a wide book, visible on a quiet one.
    expect(summary.sharpe).not.toBe(-0.03);
  });
});

describe('a fall below a peak that does not exist yet', () => {
  it('has no drawdown while the running peak is not positive', async () => {
    // A first flat bought on credit: the net worth starts two hundred thousand in the
    // red and climbs. The invested bucket is empty throughout, so nothing else on the
    // page has anything to say; the wealth curve does.
    const svc = await makeSvc(
      [
        snap('2025-01-31', 0, -200000),
        snap('2025-02-28', 0, -150000),
        snap('2025-03-31', 0, -180000),
        snap('2025-04-30', 0, 20000),
        snap('2025-05-31', 0, 15000),
      ],
      [],
    );
    const { drawdown } = await svc.build('u');

    // Three months with no positive high to be below: no ratio, and not a zero. A zero
    // there is the tile saying "at your high" to a reader who just lost thirty thousand.
    expect(drawdown.series.map((p) => p.dd)).toEqual([null, null, null, 0, -25]);
    // The deepest fall is measured over the points that have one.
    expect(drawdown.max).toBe(-25);
    expect(drawdown.current).toBe(-25);
  });

  it('answers nothing at all when no point ever has a peak to fall from', async () => {
    const svc = await makeSvc([snap('2025-01-31', 0, -200000), snap('2025-02-28', 0, -150000)], []);
    const { drawdown } = await svc.build('u');

    expect(drawdown.series.map((p) => p.dd)).toEqual([null, null]);
    expect(drawdown.max).toBeNull();
    expect(drawdown.current).toBeNull();
  });
});
