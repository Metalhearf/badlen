import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { installLocalStorage } from '../test/localStorage';
import { ApiError } from './api';
import { queryClient } from './queryClient';
import { signalAchievement, useAchievements, type AchievementsData } from './achievements';

installLocalStorage();

const get = vi.fn();
const post = vi.fn();

// The real ApiError is kept: the 403 branch of signalAchievement recognises the
// demo account with an `instanceof` check.
vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api');
  return {
    ...actual,
    api: {
      get: (path: string) => get(path) as Promise<unknown>,
      post: (path: string, body?: unknown) => post(path, body) as Promise<unknown>,
    },
  };
});

let demo = true;
vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'u1', isDemo: demo } }),
}));

/** Two tiers, one earned: enough to watch a single tick land. */
const snapshot = (): AchievementsData => ({
  tiers: [
    {
      tier: 1,
      done: 1,
      total: 1,
      complete: true,
      open: true,
      achievements: [
        { key: 'account_created', tier: 1, done: true, unlockedAt: '2026-07-29T00:00:00.000Z' },
      ],
    },
    {
      tier: 2,
      done: 0,
      total: 2,
      complete: false,
      open: true,
      achievements: [
        { key: 'privacy_tried', tier: 2, done: false, unlockedAt: null },
        { key: 'theme_picked', tier: 2, done: false, unlockedAt: null },
      ],
    },
  ],
  reachedTier: 1,
  done: 1,
  total: 3,
  pct: 33,
  unseen: [],
});

/**
 * Reads nothing but `data`, exactly like the progress page and the sidebar block:
 * a change of query status alone must not be what makes the tick appear.
 */
function Probe() {
  const { data } = useAchievements();
  return <span data-testid="done">{data ? String(data.done) : '-'}</span>;
}

const mount = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>,
  );

describe('useAchievements', () => {
  beforeEach(() => {
    demo = true;
    localStorage.clear();
    queryClient.clear();
    get.mockReset();
    post.mockReset();
    get.mockImplementation(() => Promise.resolve(snapshot()));
  });

  afterEach(() => {
    cleanup();
  });

  // The read-only demo account cannot be written to, so trying privacy mode is kept
  // in the browser. Nothing else on the progress page moves when the amounts are
  // masked, so the tick has to show up on its own: folded in anywhere else it sits
  // there unseen until the next navigation or reload, which reads as an achievement
  // that never unlocks.
  it('ticks a signal the API refused for the demo account, with nothing else re-rendering', async () => {
    post.mockRejectedValue(new ApiError(403, 'demo read-only'));
    mount();
    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('1'));

    signalAchievement('privacy_tried');

    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('2'));
    expect(post).toHaveBeenCalledWith('/achievements/signal', { key: 'privacy_tried' });
  });

  it('ticks a signal the API accepted, from the answer itself', async () => {
    demo = false;
    post.mockResolvedValue({ ok: true });
    // What the API reports once the signal is recorded.
    get
      .mockImplementationOnce(() => Promise.resolve(snapshot()))
      .mockImplementation(() => {
        const data = snapshot();
        data.tiers[1]!.achievements[1]!.done = true;
        data.tiers[1]!.done = 1;
        data.done = 2;
        return Promise.resolve(data);
      });
    mount();
    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('1'));

    signalAchievement('theme_picked');

    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('2'));
  });
});
