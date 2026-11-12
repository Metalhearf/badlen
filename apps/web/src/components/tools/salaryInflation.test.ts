import { describe, expect, it } from 'vitest';
import { PRICE_INDEX } from './priceIndex';
import { priceAt, salaryAgainstPrices } from './salaryInflation';

/**
 * The figures this simulator prints, pinned on the series that ships with it.
 *
 * They are the worked example the design was argued on: 2,000 EUR from April 2019,
 * 1,000 EUR from January 2022, read against Insee's base-2025 index. Two of them are the
 * reason the French index was chosen over the European one -- the same history read
 * against the harmonised index gives a 59.0 % real fall and a 1,167 EUR catch-up where
 * this gives 57.9 % and 1,145 EUR, against the month the design measured. A series
 * swapped for another moves every number below, which is the point of pinning them.
 *
 * The expectations are written against the index values rather than typed out, because
 * `pnpm price-index` extends the series every month and the last month moves with it. What
 * is pinned is the arithmetic: which two index values each figure divides, and the fact
 * that nothing compounds a monthly rate.
 */
describe('a salary read against the price index', () => {
  const history = [
    { month: '2019-04', amount: 2000 },
    { month: '2022-01', amount: 1000 },
  ];
  const until = PRICE_INDEX.lastMonth;
  const ratio = priceAt(until)! / priceAt('2019-04')!;

  it('says nothing at all until a line carries a month and an amount', () => {
    expect(salaryAgainstPrices([])).toBeNull();
    expect(salaryAgainstPrices([{ month: '2019-04', amount: 0 }])).toBeNull();
  });

  it('indexes the first salary rather than deflating the current one', () => {
    const read = salaryAgainstPrices(history)!;
    // What 2,000 EUR of April 2019 costs at the last published month.
    expect(read.indexedFromAmount).toBeCloseTo(2000 * ratio, 6);
    // The deflated figure still exists, for the hover, and is its exact inverse.
    expect(read.deflatedCurrent).toBeCloseTo(1000 / ratio, 6);
  });

  it('separates what a payslip announced from what prices left of it', () => {
    const read = salaryAgainstPrices(history)!;
    expect(read.nominalChangePct).toBeCloseTo(-50, 6);
    expect(read.realChangePct).toBeCloseTo((1000 / (2000 * ratio) - 1) * 100, 6);
    // The two are not the same statement, and the real one is the harsher.
    expect(read.realChangePct).toBeLessThan(read.nominalChangePct);
  });

  it('asks the catch-up only of the inflation since the last change', () => {
    const read = salaryAgainstPrices(history)!;
    const sinceLastChange = priceAt(until)! / priceAt('2022-01')!;
    expect(read.catchUpFrom).toBe('2022-01');
    expect(read.catchUpPct).toBeCloseTo((sinceLastChange - 1) * 100, 6);
    expect(read.catchUpAmount).toBeCloseTo(1000 * sinceLastChange, 6);
    // Not the whole window: the raise asked for is smaller than the one that would undo
    // the 2019 fall as well, and the sentence says "and only since that date".
    expect(read.catchUpAmount).toBeLessThan(read.indexedFromAmount);
  });

  /**
   * The design's own example, to the centime, so the choice of index stays checkable.
   * April 2019 to May 2026 is the window the European index gave 1,167.0 EUR on.
   */
  it('gives the French answer on the window the two indices were compared over', () => {
    const toMay2026 = priceAt('2026-05')! / priceAt('2022-01')!;
    expect(1000 * toMay2026).toBeCloseTo(1145.3, 1);
    expect((priceAt('2026-05')! / priceAt('2019-04')! - 1) * 100).toBeCloseTo(18.81, 2);
  });

  it('counts a salary that never changed as a loss to prices alone', () => {
    const read = salaryAgainstPrices([{ month: '2019-04', amount: 2000 }])!;
    expect(read.lastChange).toBeNull();
    expect(read.nominalChangePct).toBe(0);
    expect(read.realChangePct).toBeCloseTo((1 / ratio - 1) * 100, 6);
    expect(read.catchUpFrom).toBe('2019-04');
  });

  it('draws a change the index has not reached yet and leaves it out of the figures', () => {
    const [year, month] = until.split('-').map(Number) as [number, number];
    const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
    const read = salaryAgainstPrices([...history, { month: next, amount: 1500 }])!;
    expect(read.pending).toEqual([next]);
    // The figures still read the salary in force at the last published month.
    expect(read.currentAmount).toBe(1000);
    expect(read.catchUpFrom).toBe('2022-01');
    // And the chart carries the step, with no indexed value beside it.
    const drawn = read.series[read.series.length - 1]!;
    expect(drawn.month).toBe(next);
    expect(drawn.nominal).toBe(1500);
    expect(drawn.indexed).toBeNull();
  });

  it('draws one point a month, in steps, from the first salary to the last price', () => {
    const read = salaryAgainstPrices(history)!;
    expect(read.series[0]).toMatchObject({ month: '2019-04', nominal: 2000 });
    expect(read.series[read.series.length - 1]!.month).toBe(until);
    // The month before the change still pays the old salary: a salary moves in steps.
    expect(read.series.find((p) => p.month === '2021-12')!.nominal).toBe(2000);
    expect(read.series.find((p) => p.month === '2022-01')!.nominal).toBe(1000);
    // The indexed line starts on the first salary itself, by construction.
    expect(read.series[0]!.indexed).toBeCloseTo(2000, 6);
  });

  it('reads lines in whatever order they were typed, and refuses months it has no price for', () => {
    const read = salaryAgainstPrices([history[1]!, history[0]!])!;
    expect(read.from).toBe('2019-04');
    expect(priceAt('1995-12')).toBeNull();
    expect(priceAt(PRICE_INDEX.firstMonth)).toBe(PRICE_INDEX.values[0]);
  });
});

describe('a catch-up after prices fell', () => {
  it('is never a cut: it falls back to the first month', () => {
    // The last change sits on the dearest month on file, so prices can only have fallen since.
    const { values, firstMonth } = PRICE_INDEX;
    const peak = values.findIndex((v) => v === Math.max(...values));
    const [y, m] = firstMonth.split('-').map(Number);
    const month = new Date(Date.UTC(y!, m! - 1 + peak, 1)).toISOString().slice(0, 7);
    const read = salaryAgainstPrices([
      { month: '2020-01', amount: 2000 },
      { month, amount: 2050 },
    ])!;

    expect(read.realChangePct).toBeLessThan(0);
    expect(read.catchUpFrom).toBe('2020-01');
    expect(read.catchUpPct).toBeGreaterThan(0);
  });
});
