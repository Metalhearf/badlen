import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

const storage = installLocalStorage();

/**
 * Nobody decides to start over without knowing how far they had got, so the card
 * that offers to erase the progress says what there is to erase first.
 *
 * What this file holds to: the recap counts the two things the buttons touch and
 * names neither accounts nor transactions (the sentence above it promises those are
 * untouched), an account that has started nothing reads a sentence instead of an
 * empty ring, and the figures follow a reset rather than surviving it.
 */

const get = vi.fn();
const del = vi.fn();
const put = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (path: string) => get(path),
    del: (path: string) => del(path),
    put: (path: string, body: unknown) => put(path, body),
  },
}));

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { username: 'ada', isDemo: false }, refresh: vi.fn() }),
}));

const { ProgressResetCard } = await import('./AccountTab');
const { setChapterRead } = await import('../../lib/courseProgress');
const { COURSE_OUTLINE, COURSE_SECTIONS } = await import('../../lib/courseOutline');

const t = (key: string, opts?: Record<string, unknown>) => i18n.t(key, opts ?? {});

interface Item {
  key: string;
  done: boolean;
}

/**
 * An achievements payload shaped like the API's, from the keys said to be earned.
 * Only `account_created` is free: every account that exists carries it, which is
 * exactly what the empty case has to see through.
 */
function achievements(earned: string[]) {
  const keys = ['account_created', 'theme_picked', 'first_account', 'totp_enabled'];
  const items: Item[] = keys.map((key) => ({ key, done: earned.includes(key) }));
  const done = items.filter((a) => a.done).length;
  return {
    tiers: [
      {
        tier: 1,
        done,
        total: items.length,
        complete: done === items.length,
        open: true,
        achievements: items.map((a) => ({ ...a, tier: 1, unlockedAt: null })),
      },
    ],
    reachedTier: done === items.length ? 1 : 0,
    done,
    total: items.length,
    pct: Math.round((done / items.length) * 100),
    unseen: [],
  };
}

function answer(path: string) {
  if (path === '/course/progress') return Promise.resolve({ read: {}, quiz: {} });
  return Promise.resolve(achievements(['account_created']));
}

/** Mount the card and let the achievements query and the course mirror land. */
async function mount() {
  await act(async () => {
    render(
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
          })
        }
      >
        <ProgressResetCard />
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const press = async (label: string) => {
  await act(async () => {
    screen.getByRole('button', { name: t(`settings:${label}`) }).click();
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

afterEach(() => {
  cleanup();
  get.mockReset();
  del.mockReset();
  put.mockReset();
  storage.clear();
  // The course store is a module singleton: empty it between cases the way the
  // card's own button does, so one test's chapters are not the next one's.
  for (const c of COURSE_OUTLINE) setChapterRead(c.slug, c.total, false);
});

describe('the progress reset card', () => {
  it('recaps the tier, the achievements and the course before offering to erase them', async () => {
    get.mockImplementation((path: string) =>
      path === '/course/progress'
        ? Promise.resolve({ read: {}, quiz: {} })
        : Promise.resolve(achievements(['account_created', 'theme_picked', 'first_account'])),
    );
    // One chapter behind them, so the course line has a real number to show.
    const first = COURSE_OUTLINE[0]!;
    setChapterRead(first.slug, first.total, true);

    await mount();

    expect(screen.getByText(t('progress:overall', { done: 3, total: 4 }))).toBeTruthy();
    expect(screen.getByText(t('progress:noTierYet'))).toBeTruthy();
    expect(
      screen.getByText(
        t('settings:progressReset.recapCourse', { count: first.total, total: COURSE_SECTIONS }),
      ),
    ).toBeTruthy();
    // The share is drawn as the arc the sidebar and the progression page draw.
    expect(screen.getByText(t('progress:percent', { pct: 75 }))).toBeTruthy();
    // And the warning above it stays exact: nothing here counts a figure the reset
    // does not touch.
    expect(screen.getByText(t('settings:progressReset.description'))).toBeTruthy();
  });

  it('names the tier once one is complete', async () => {
    get.mockImplementation((path: string) =>
      path === '/course/progress'
        ? Promise.resolve({ read: {}, quiz: {} })
        : Promise.resolve(
            achievements(['account_created', 'theme_picked', 'first_account', 'totp_enabled']),
          ),
    );
    await mount();
    expect(
      screen.getByText(
        t('progress:currentTier', { medal: '🌱', name: t('progress:tiers.1.name') }),
      ),
    ).toBeTruthy();
  });

  it('says so in a sentence when nothing has been started', async () => {
    get.mockImplementation(answer);
    await mount();

    expect(screen.getByText(t('settings:progressReset.recapEmpty'))).toBeTruthy();
    // No ring at nothing under a destructive button: it reads as a page that failed.
    expect(screen.queryByText(t('progress:percent', { pct: 25 }))).toBeNull();
    expect(screen.queryByText(t('progress:overall', { done: 1, total: 4 }))).toBeNull();
  });

  it('follows the reset it just ran instead of showing what was erased', async () => {
    get.mockImplementation((path: string) =>
      path === '/course/progress'
        ? Promise.resolve({ read: {}, quiz: {} })
        : Promise.resolve(achievements(['account_created', 'theme_picked'])),
    );
    const first = COURSE_OUTLINE[0]!;
    setChapterRead(first.slug, first.total, true);
    del.mockResolvedValue({});
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);

    await mount();
    expect(
      screen.getByText(
        t('settings:progressReset.recapCourse', { count: first.total, total: COURSE_SECTIONS }),
      ),
    ).toBeTruthy();

    await press('progressReset.course');

    expect(del).toHaveBeenCalledWith('/course/progress');
    expect(screen.getByText(t('settings:progressReset.doneCourse'))).toBeTruthy();
    expect(
      screen.getByText(
        t('settings:progressReset.recapCourse', { count: 0, total: COURSE_SECTIONS }),
      ),
    ).toBeTruthy();
    confirm.mockRestore();
  });
});
