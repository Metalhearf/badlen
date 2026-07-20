import { describe, it, expect } from 'vitest';
import { windowStart, computeWindowChange, positionGain } from './perf.js';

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

describe('positionGain', () => {
  it('computes unrealised gain', () => {
    expect(positionGain('1500', '1000')).toEqual({ abs: '500', pct: 50 });
    expect(positionGain('800', '1000')).toEqual({ abs: '-200', pct: -20 });
  });
});
