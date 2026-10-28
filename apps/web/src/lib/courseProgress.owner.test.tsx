import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

/**
 * One browser, two readers: the demo's sample, then someone signing in to their own
 * account. What `AuthProvider` publishes is played by hand, `setReader` and the clear of a
 * sign-out, since the session here is a stub.
 */
const { get, put } = await import('../test/doubles/api');
let user: { id: string; isDemo: boolean } = { id: 'demo', isDemo: true };
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user }));

const { setDemoSession, setReader } = await import('./demoSession');
const { clearPreferences } = await import('./preferences');
const course = await import('./courseProgress');

const lesson = (id: string) => ({ id, quiz: [{ answer: 0, options: ['a', 'b'] }] });
const CHAPTERS = [
  { lessons: [lesson('a1'), lesson('a2')] },
  { lessons: [lesson('b1'), lesson('b2')] },
  { lessons: [lesson('c1'), lesson('c2'), lesson('c3')] },
];

afterEach(() => {
  vi.useRealTimers();
});

describe('course progress belongs to the account that made it', () => {
  it("never shows nor pushes the demo's sample to the next account on this browser", async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    get.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/course/progress'
          ? { read: {}, quiz: {}, lessons: { done: [], answers: {}, reviews: {} } }
          : {},
      ),
    );

    setReader('demo');
    setDemoSession(true);
    const demo = renderHook(() => course.useProgress());
    act(() => course.seedDemoProgress(CHAPTERS));
    expect(demo.result.current.done.length).toBeGreaterThan(0);
    demo.unmount();

    // Signing out, the way AuthProvider does it.
    setReader(null);
    setDemoSession(false);
    clearPreferences();

    user = { id: 'fresh', isDemo: false };
    setReader('fresh');
    const fresh = renderHook(() => {
      course.useCourseSync();
      return course.useProgress();
    });
    expect(fresh.result.current.done).toEqual([]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(fresh.result.current).toMatchObject({ done: [], answers: {}, reviews: {} });
    expect(put).not.toHaveBeenCalled();
  });
});
