import { describe, it, expect } from 'vitest';
import { windowStart, computeWindowChange } from './perf.js';

const NOW = new Date('2026-07-20T12:00:00Z');

describe('windowStart', () => {
  it('computes bounds relative to now', () => {
    expect(windowStart(NOW, 'ytd')).toEqual(new Date('2026-01-01T00:00:00Z'));
    expect(windowStart(NOW, '7d')).toEqual(new Date('2026-07-13T12:00:00Z'));
    expect(windowStart(NOW, '1y')).toEqual(new Date('2025-07-20T12:00:00Z'));
    expect(windowStart(NOW, 'all')).toBeNull();
  });
});

describe('computeWindowChange', () => {
  const points = [
    { date: '2026-01-01', value: '1000' },
    { date: '2026-07-01', value: '1200' },
    { date: '2026-07-19', value: '1500' },
  ];

  it('uses the last snapshot at or before the window start as baseline', () => {
    const ytd = computeWindowChange(points, 'ytd', NOW)!;
    expect(ytd.startValue).toBe('1000');
    expect(ytd.endValue).toBe('1500');
    expect(ytd.pct).toBe(50);
  });

  it('falls back to the first point when none precedes the window', () => {
    const all = computeWindowChange(points, 'all', NOW)!;
    expect(all.startValue).toBe('1000');
    expect(all.abs).toBe('500');
  });

  it('returns null on empty series', () => {
    expect(computeWindowChange([], '1m', NOW)).toBeNull();
  });
});

describe('windowStart: cas limites', () => {
  it('covers every offered window', () => {
    expect(windowStart(NOW, '24h')).toEqual(new Date('2026-07-19T12:00:00Z'));
    expect(windowStart(NOW, '1m')).toEqual(new Date('2026-06-20T12:00:00Z'));
    expect(windowStart(NOW, '3m')).toEqual(new Date('2026-04-20T12:00:00Z'));
  });

  it('starts the year-to-date window on the first day of the year, even on that day', () => {
    expect(windowStart(new Date('2026-01-01T09:00:00Z'), 'ytd')).toEqual(
      new Date('2026-01-01T00:00:00Z'),
    );
  });

  // Stepping a month back off a 31st lands in the following month, because a
  // 31 February does not exist: 31 March - 1 month reads 3 March, not 28
  // February. The baseline is "the last point at or before the start", so a
  // window that is three days short only shifts which snapshot is the baseline.
  // Pinned rather than fixed.
  it('overshoots by a few days when the month it lands in is shorter', () => {
    expect(windowStart(new Date('2026-03-31T12:00:00Z'), '1m')).toEqual(
      new Date('2026-03-03T12:00:00Z'),
    );
    expect(windowStart(new Date('2026-05-31T12:00:00Z'), '3m')).toEqual(
      new Date('2026-03-03T12:00:00Z'),
    );
    expect(windowStart(new Date('2028-02-29T12:00:00Z'), '1y')).toEqual(
      new Date('2027-03-01T12:00:00Z'),
    );
  });
});

describe('computeWindowChange: cas limites', () => {
  it('sorts the series before reading its ends', () => {
    const change = computeWindowChange(
      [
        { date: '2026-07-01', value: '1200' },
        { date: '2026-01-01', value: '1000' },
      ],
      'all',
      NOW,
    )!;
    expect(change.startValue).toBe('1000');
    expect(change.endValue).toBe('1200');
    expect(change.pct).toBe(20);
  });

  it('reports a flat change on a single point', () => {
    const change = computeWindowChange([{ date: '2026-07-01', value: '1200' }], '7d', NOW)!;
    expect(change).toEqual({ startValue: '1200', endValue: '1200', abs: '0', pct: 0 });
  });

  it('accepts Date objects and numbers as well as strings', () => {
    const change = computeWindowChange(
      [
        { date: new Date('2026-01-01T00:00:00Z'), value: 1000.5 },
        { date: new Date('2026-07-01T00:00:00Z'), value: 1200.25 },
      ],
      'all',
      NOW,
    )!;
    expect(change.abs).toBe('199.75');
  });

  it('keeps the absolute move but no ratio when the baseline is zero', () => {
    const change = computeWindowChange(
      [
        { date: '2026-01-01', value: '0' },
        { date: '2026-07-01', value: '500' },
      ],
      'ytd',
      NOW,
    )!;
    expect(change.abs).toBe('500');
    expect(change.pct).toBe(0);
  });

  // Net worth in the red: the euros gained and the ratio now agree in sign, which
  // is what the dashboard shows side by side. Same convention as pctChange.
  it('reports a net worth in the red climbing as a gain in both euros and percent', () => {
    const change = computeWindowChange(
      [
        { date: '2026-01-01', value: '-1000' },
        { date: '2026-07-01', value: '-500' },
      ],
      'ytd',
      NOW,
    )!;
    expect(change.abs).toBe('500');
    expect(change.pct).toBe(50);
  });

  it('adds up to the cent over a series of cent-sized moves', () => {
    const change = computeWindowChange(
      [
        { date: '2026-01-01', value: '0.1' },
        { date: '2026-07-01', value: '0.3' },
      ],
      'ytd',
      NOW,
    )!;
    expect(change.abs).toBe('0.2');
    expect(change.pct).toBe(200);
  });

  it('takes the last of two points sharing one date as the end value', () => {
    const change = computeWindowChange(
      [
        { date: '2026-07-19', value: '1500' },
        { date: '2026-07-19', value: '1600' },
      ],
      'all',
      NOW,
    )!;
    expect(change.endValue).toBe('1600');
  });
});
