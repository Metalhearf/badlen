// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. The label, which reads the
// reader's stored preferences, is asserted where it is shown: WindowSelect's trigger and
// the spending ring's heading.
import { describe, it, expect } from 'vitest';
import { windowStart } from '@badlen/shared';
import { overWindow, periodBounds, periodKey, periodQuery, type Period } from './period';

const RANGE: Period = { kind: 'range', from: '2026-03-12', to: '2026-08-04' };
const NOW = new Date('2026-10-13T10:00:00.000Z');

describe('a period as a route reads it', () => {
  it('names a shortcut or two days, never both', () => {
    expect(periodQuery(overWindow('3m'))).toBe('window=3m');
    expect(periodQuery(RANGE)).toBe('from=2026-03-12&to=2026-08-04');
  });

  // The key is what tells two answers apart in the cache. A plage and a shortcut that
  // shared one would leave the reader looking at the other one's curve.
  it('keys the two shapes apart', () => {
    expect(periodKey(overWindow('1y'))).toBe('1y');
    expect(periodKey(RANGE)).toBe('2026-03-12:2026-08-04');
    expect(periodKey({ kind: 'range', from: '2026-03-12', to: '2026-08-05' })).not.toBe(
      periodKey(RANGE),
    );
  });
});

describe('a period as instants', () => {
  it('runs a shortcut from its own start to now', () => {
    expect(periodBounds(overWindow('7d'), NOW)).toEqual({ from: windowStart(NOW, '7d'), to: null });
    // The longest one has no lower bound at all rather than an invented one.
    expect(periodBounds(overWindow('all'), NOW).from).toBeNull();
  });

  // The last day is inside the period: a reader who types the 4th of August means the
  // whole of it, and a bound at its midnight drops that day without saying so.
  it('takes a plage from the first instant of its first day to the last of its last', () => {
    expect(periodBounds(RANGE, NOW)).toEqual({
      from: new Date('2026-03-12T00:00:00.000Z'),
      to: new Date('2026-08-04T23:59:59.999Z'),
    });
  });
});
