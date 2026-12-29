// @vitest-environment node
// Nothing here renders: this is arithmetic.
import { describe, expect, it } from 'vitest';
import { dayKey, projectBalance } from './forecast';

/* The captain's approved forecast: the balance day by day, dated lines as they fall and the
   everyday spending every day. */
const TODAY = new Date(2026, 11, 29);
const UPCOMING = [
  { date: '2026-12-31', label: 'Loyer', amount: '-100.00', cycle: 1 },
  { date: '2027-01-05', label: 'Salaire', amount: '300.00', cycle: 1 },
  { date: '2027-03-01', label: 'Assurance', amount: '-50.00', cycle: 1 },
];

describe('projectBalance', () => {
  it('counts the everyday spending daily and a dated line on its day', () => {
    const { points, low, last } = projectBalance(UPCOMING, 10, 1000, 30, TODAY);
    expect(points).toHaveLength(31);
    expect(points[0]).toEqual({ day: '2026-12-29', balance: 1000 });
    expect(points[2]).toEqual({ day: '2026-12-31', balance: 880 });
    expect(low).toEqual({ day: '2027-01-04', balance: 840 });
    // 1000 - 30 * 10 - 100 + 300
    expect(last).toEqual({ day: '2027-01-28', balance: 900 });
  });

  it('leaves out lines past the horizon', () => {
    const { items } = projectBalance(UPCOMING, 0, 0, 30, TODAY);
    expect(items.map((u) => u.label)).toEqual(['Loyer', 'Salaire']);
    expect(projectBalance(UPCOMING, 0, 0, 90, TODAY).items).toHaveLength(3);
  });

  it('counts days across a month end', () => {
    expect(dayKey(TODAY, 3)).toBe('2027-01-01');
  });
});
