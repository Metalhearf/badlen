import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHeldFor, useMinShown } from './demoDownload';

describe('useHeldFor', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('stays false when the activity ends before the delay (a cached visit)', () => {
    const { result, rerender } = renderHook(({ on }) => useHeldFor(on, 400), {
      initialProps: { on: true },
    });
    act(() => vi.advanceTimersByTime(399));
    rerender({ on: false });
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current).toBe(false);
  });

  it('turns true once the delay has elapsed, and false when the activity stops', () => {
    const { result, rerender } = renderHook(({ on }) => useHeldFor(on, 400), {
      initialProps: { on: true },
    });
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(400));
    expect(result.current).toBe(true);
    rerender({ on: false });
    expect(result.current).toBe(false);
  });
});

describe('useMinShown', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps a value for the minimum, then jumps to the latest and skips the ones between', () => {
    const { result, rerender } = renderHook(({ v }) => useMinShown(v, 1000), {
      initialProps: { v: 'a' },
    });
    act(() => vi.advanceTimersByTime(300));
    rerender({ v: 'b' });
    rerender({ v: 'c' });
    expect(result.current).toBe('a');
    act(() => vi.advanceTimersByTime(699));
    expect(result.current).toBe('a');
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe('c');
  });

  it('swaps at once when the shown value has already stayed long enough', () => {
    const { result, rerender } = renderHook(({ v }) => useMinShown(v, 1000), {
      initialProps: { v: 'a' },
    });
    act(() => vi.advanceTimersByTime(2000));
    rerender({ v: 'b' });
    act(() => vi.advanceTimersByTime(0));
    expect(result.current).toBe('b');
  });
});
