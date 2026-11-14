import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { readerInZone } from '../test/timeZone';
import { formatDate } from './preferences';
import { periodLabel } from './period';
import { useMonthTick } from '../components/analytics/chartKit';

// A stored day travels as UTC midnight, which is the evening before in the Antilles.
describe('a stored day read west of Greenwich', () => {
  readerInZone('America/Martinique');

  it('is the day it was stored as, in every shape it arrives in', () => {
    expect(formatDate('2026-03-01', 'dmy')).toBe('01/03/2026');
    expect(formatDate('2026-03-01T00:00:00.000Z', 'dmy')).toBe('01/03/2026');
    expect(formatDate(Date.parse('2026-03-01T00:00:00.000Z'), 'iso')).toBe('2026-03-01');
    expect(formatDate('2026-03-01', 'locale')).toBe('01 mars 2026');
  });

  it('leaves an instant on the reader’s own day', () => {
    expect(formatDate('2026-03-01T02:00:00.000Z', 'dmy')).toBe('28/02/2026');
  });

  it('labels a period by its own first and last days', () => {
    expect(periodLabel({ kind: 'range', from: '2026-03-01', to: '2026-03-31' })).toBe(
      '01 mars 2026 – 31 mars 2026',
    );
  });

  it('ticks a month key with that month', () => {
    const { result } = renderHook(() => useMonthTick());
    expect(result.current('2026-01')).toBe('janv. 2026');
  });
});
