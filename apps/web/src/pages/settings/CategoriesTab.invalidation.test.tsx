import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import { qk } from '../../lib/queryKeys';

installLocalStorage();

const get = vi.fn();
const post = vi.fn();

vi.mock('../../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: (path: string, body?: unknown) => post(path, body),
    patch: vi.fn(),
    del: vi.fn(),
  },
  ApiError: class extends Error {},
}));

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { username: 'ada', isDemo: false } }),
}));

const { CategoriesTab } = await import('./CategoriesTab');
const i18n = (await import('../../i18n')).default;

/** Two ticks, the second of which runs the timer react-query notifies through. */
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  });

/**
 * The answers a reader has on screen elsewhere when they come to this tab, seeded so the
 * run below has something stale to leave behind.
 */
const ON_SCREEN_ELSEWHERE = {
  budget: qk.budget('1y', 'all', false, '', '', 'fr'),
  dashboard: qk.dashboard('1y', 'all', false),
  insights: qk.insights('fr'),
  summary: qk.categories('summary', '1y'),
  movements: qk.movements(['a1'], 50),
  transactions: qk.transactions(),
} as const;

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * Filing operations automatically is one act offered from two screens: this tab and the
 * operations page. The two carried lists of their own, and this one named two keys where
 * the other named seven, so a reader who ran it from the settings went back to a budget,
 * a wealth curve and a set of insight cards still totalling the categories the run had
 * just moved. `staleTime` is 30 seconds, so those figures stayed wrong for half a minute
 * on a screen that had asked for them to change.
 */
describe('recategorising from the settings', () => {
  it('expires every answer the run moved, not only the two it reads', async () => {
    get.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/categories'
          ? [{ id: 'home', name: 'Logement', parentId: null }]
          : path === '/categories/rules'
            ? []
            : [],
      ),
    );
    post.mockResolvedValue({ categorized: 12 });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    for (const key of Object.values(ON_SCREEN_ELSEWHERE)) {
      client.setQueryData(key, 'the total before the run');
    }

    render(
      <QueryClientProvider client={client}>
        <CategoriesTab />
      </QueryClientProvider>,
    );
    await settle();

    const button = await screen.findByRole('button', { name: /^recatégoriser$/i });
    await act(async () => {
      button.click();
    });
    await settle();

    expect(post).toHaveBeenCalledWith('/transactions/auto-categorize', {});
    // The banner that says the run landed, so what follows is asserted after the write
    // and not beside a click that went nowhere.
    expect((await screen.findByRole('status')).textContent).toContain('12');

    const stale = Object.entries(ON_SCREEN_ELSEWHERE)
      .filter(([, key]) => client.getQueryState(key)?.isInvalidated === true)
      .map(([name]) => name);
    expect(stale.sort()).toEqual([
      'budget',
      'dashboard',
      'insights',
      'movements',
      'summary',
      'transactions',
    ]);
  });
});
