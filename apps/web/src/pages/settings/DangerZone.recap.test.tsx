import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { act, cleanup, render, screen } from '@testing-library/react';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

const storage = installLocalStorage();

/**
 * Nobody decides to start over without knowing how far they had got, so the confirmation
 * that would erase the progress says what there is to erase first.
 *
 * What this file holds to: the recap counts the two things those rows touch and names
 * neither accounts nor transactions (their "what stays" line promises those are
 * untouched), an account that has started nothing reads a sentence instead of an empty
 * ring, and the figures follow a reset rather than surviving it.
 *
 * It is asserted inside the open row and not on the card, which is where it moved when the
 * three cards became one list: four rows each carrying a ring would be a dashboard, and
 * the figures are wanted at the moment of the decision.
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
  useAuth: () => ({ user: { username: 'ada', isDemo: false }, refresh: vi.fn(), logout: vi.fn() }),
}));

const { DangerZoneCard } = await import('./DangerZone');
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

/** Everything the card asks the server for, from one place. */
function answers(earned: string[]) {
  return (path: string) => {
    if (path === '/course/progress') return Promise.resolve({ read: {}, quiz: {} });
    if (path.startsWith('/auth/2fa')) return Promise.resolve({ enabled: false });
    if (path.includes('deletion')) return Promise.resolve({ allowed: true, lastRealUser: false });
    return Promise.resolve(achievements(earned));
  };
}

/** Let react-query's notifications, which go through a `setTimeout(cb, 0)`, land. */
const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

/** Mount the card and let its queries answer. */
async function mount() {
  await act(async () => {
    render(
      <MemoryRouter>
        <QueryClientProvider
          client={
            new QueryClient({
              defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
            })
          }
        >
          <DangerZoneCard />
        </QueryClientProvider>
      </MemoryRouter>,
    );
  });
  await settle();
}

/** Open one row of the list, then let the recap's own queries land. */
const open = async (id: 'achievements' | 'course') => {
  const button = () =>
    screen.getByRole('button', {
      name: t(`settings:danger.list.${id}.action`),
    }) as HTMLButtonElement;
  await act(async () => button().click());
  await settle();
};

/** Press the button that finishes the open row. */
const confirm = async (id: 'achievements' | 'course') => {
  await act(async () => {
    screen.getByRole('button', { name: t(`settings:danger.list.${id}.confirmAction`) }).click();
  });
  await settle();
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

describe('the recap inside a progress confirmation', () => {
  it('recaps the tier, the achievements and the course before offering to erase them', async () => {
    get.mockImplementation(answers(['account_created', 'theme_picked', 'first_account']));
    // One chapter behind them, so the course line has a real number to show.
    const first = COURSE_OUTLINE[0]!;
    setChapterRead(first.slug, first.total, true);

    await mount();
    // Nothing of the sort while the list is being read: the figures belong to the moment
    // of the decision, not to the comparison of four rows.
    expect(screen.queryByText(t('progress:overall', { done: 3, total: 4 }))).toBeNull();

    await open('achievements');

    expect(screen.getByText(t('progress:overall', { done: 3, total: 4 }))).toBeTruthy();
    expect(screen.getByText(t('progress:noTierYet'))).toBeTruthy();
    expect(
      screen.getByText(
        t('settings:danger.recapCourse', { count: first.total, total: COURSE_SECTIONS }),
      ),
    ).toBeTruthy();
    // The share is drawn as the arc the sidebar and the progression page draw.
    expect(screen.getByText(t('progress:percent', { pct: 75 }))).toBeTruthy();
    // And the row's promise stays exact: nothing here counts a figure the reset does not
    // touch.
    expect(screen.getByText(t('settings:danger.list.achievements.keeps'))).toBeTruthy();
  });

  it('names the tier once one is complete', async () => {
    get.mockImplementation(
      answers(['account_created', 'theme_picked', 'first_account', 'totp_enabled']),
    );
    await mount();
    await open('course');
    expect(
      screen.getByText(
        t('progress:currentTier', { medal: '🌱', name: t('progress:tiers.1.name') }),
      ),
    ).toBeTruthy();
  });

  it('says so in a sentence when nothing has been started', async () => {
    get.mockImplementation(answers(['account_created']));
    await mount();
    await open('achievements');

    expect(screen.getByText(t('settings:danger.recapEmpty'))).toBeTruthy();
    // No ring at nothing above a destructive button: it reads as a panel that failed.
    expect(screen.queryByText(t('progress:percent', { pct: 25 }))).toBeNull();
    expect(screen.queryByText(t('progress:overall', { done: 1, total: 4 }))).toBeNull();
  });

  it('follows the reset it just ran instead of showing what was erased', async () => {
    get.mockImplementation(answers(['account_created', 'theme_picked']));
    const first = COURSE_OUTLINE[0]!;
    setChapterRead(first.slug, first.total, true);
    del.mockResolvedValue({});

    await mount();
    await open('course');
    expect(
      screen.getByText(
        t('settings:danger.recapCourse', { count: first.total, total: COURSE_SECTIONS }),
      ),
    ).toBeTruthy();

    await confirm('course');
    expect(del).toHaveBeenCalledWith('/course/progress');
    expect(screen.getByText(t('settings:danger.list.course.done'))).toBeTruthy();

    // Reopened, the recap reads the course that is now empty rather than the one it was
    // opened on.
    await open('course');
    expect(
      screen.getByText(t('settings:danger.recapCourse', { count: 0, total: COURSE_SECTIONS })),
    ).toBeTruthy();
  });
});
