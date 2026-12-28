// @vitest-environment node
// Source of the intent: recharts measured every date label of a daily history, 230 to 446
// forced layouts in one task (audit of every screen); a time axis is given its ticks.
import { describe, expect, it } from 'vitest';
import { timeTicks } from './chart';

describe('timeTicks', () => {
  it('spreads five ticks evenly from the first day to the last', () => {
    const rows = [{ date: '2026-01-01' }, { date: '2026-01-03' }, { date: '2026-01-09' }];
    expect(timeTicks(rows)).toEqual([
      Date.UTC(2026, 0, 1),
      Date.UTC(2026, 0, 3),
      Date.UTC(2026, 0, 5),
      Date.UTC(2026, 0, 7),
      Date.UTC(2026, 0, 9),
    ]);
  });

  it('gives a history of one day a single tick and none for no history', () => {
    expect(timeTicks([{ date: '2026-03-05' }])).toEqual([Date.UTC(2026, 2, 5)]);
    expect(timeTicks([])).toEqual([]);
  });
});
