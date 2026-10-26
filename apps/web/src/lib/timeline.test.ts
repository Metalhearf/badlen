import { describe, expect, it } from 'vitest';
import { ageOn, dayTime, jumpAt, monthsFromNow } from './timeline';

describe('the arithmetic under the markers', () => {
  it('reads the jump a marker sits on, from the row before to the row at or after it', () => {
    const rows = [
      { date: '2015-09-01', gross: 10_000, debt: 0 },
      { date: '2015-10-01', gross: 210_000, debt: 195_000 },
      { date: '2015-11-01', gross: 211_000, debt: 194_500 },
    ];
    const pick = (r: (typeof rows)[number]) => ({ gross: r.gross, debt: r.debt });
    expect(jumpAt(rows, dayTime('2015-10-01'), pick)).toEqual({ gross: 200_000, debt: 195_000 });
    // Before the first row or past the last, there is nothing to compare.
    expect(jumpAt(rows, dayTime('2015-08-01'), pick)).toBeNull();
    expect(jumpAt(rows, dayTime('2016-01-01'), pick)).toBeNull();
  });

  it('counts an age in whole years, birthday included', () => {
    expect(ageOn('1988-06-15', '2026-06-14')).toBe(37);
    expect(ageOn('1988-06-15', '2026-06-15')).toBe(38);
  });

  it('counts months from the month of today', () => {
    expect(monthsFromNow('2027-04-01', new Date('2026-10-26T00:00:00Z'))).toBe(6);
    expect(monthsFromNow('2052-06-15', new Date('2026-10-26T00:00:00Z'))).toBe(308);
  });
});
