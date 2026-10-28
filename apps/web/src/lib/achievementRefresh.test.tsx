import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { ALL_KEYS, SIGNAL_KEYS, achievementsFixture } from '../test/achievements';
import type { AchievementsData } from './achievements';
import { reloadModuleGraph } from '../test/modules';
import { del, get, patch, post, put } from '../test/doubles/api';

/**
 * The answer being asked for again the moment a write earns a criterion.
 *
 * Most criteria are DERIVED, recomputed by the API from the reader's own rows on every
 * read, so no gesture reports them and nothing in the browser knows one has just been
 * earned. `useAchievements` holds a minute of `staleTime` on purpose, so without this the
 * unlock appears at the next read, a minute later and on another page.
 *
 * One subscription to the write layer is the fix, which is what makes it testable here
 * rather than gesture by gesture: `api` is the single chokepoint every write goes through,
 * so this file replaces the transport under the real `api` and drives writes through it.
 */

installLocalStorage();
installMatchMedia();

const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { id: 'u1', username: 'lecteur', isDemo: false }, logout: () => {} }));
/** Every request the page made, in order: the path and the verb. */
let calls: { path: string; method: string }[] = [];

/**
 * The `/achievements` answer the API is holding at this instant. A gesture moves it,
 * the way the API would: the criterion is earned for good, and it is listed as unseen
 * until a card names it.
 */
let earned: string[] = [];
let answer: AchievementsData = achievementsFixture([]);

/** Earns criteria server-side, exactly as an accepted write does. */
function earn(...keys: string[]) {
  earned = [...earned, ...keys];
  answer = { ...achievementsFixture(earned), unseen: keys };
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
  // Every request goes through the real `request()`, so the transport is what gets
  // replaced. `/api` is stripped back off: the paths this file reasons about are the
  // ones the call sites write.
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = String(url).replace(/^\/api/, '');
      const method = init?.method ?? 'GET';
      calls.push({ path, method });
      const body: unknown = path.startsWith('/achievements') && method === 'GET' ? answer : {};
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(body),
      } as Response);
    }),
  );
});

beforeEach(() => {
  calls = [];
  earned = [];
  answer = achievementsFixture([]);
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

/**
 * A fresh copy of the module graph, which is what a fresh page load is. It matters
 * twice here: the subscription to the write layer is taken when `lib/achievements`
 * loads, and both halves have to come from the same copy of `lib/api` for the listener
 * to be the one that request notifies.
 *
 * And the transport has to be the real one, since what is under test is the announcement
 * `request()` makes on an accepted write. The setup file puts a double of the module in
 * front of every suite, so here that double is pointed straight back at the copy of the
 * real transport this page load just took: the pages under test call the double, the
 * double calls `request()`, and the listener notified is the one this graph subscribed.
 */
async function freshModules() {
  await reloadModuleGraph();
  const real = (await vi.importActual<typeof import('./api')>('./api')).api;
  get.mockImplementation((path) => real.get(path));
  post.mockImplementation((path, body) => real.post(path, body));
  put.mockImplementation((path, body) => real.put(path, body));
  patch.mockImplementation((path, body) => real.patch(path, body));
  del.mockImplementation((path, body) => real.del(path, body));
  return {
    api: real,
    achievements: await import('./achievements'),
    queryClient: (await import('./queryClient')).queryClient,
    AchievementToasts: (await import('../components/progress/AchievementToasts')).AchievementToasts,
  };
}

/** How many times the page has asked for the achievements answer. */
const reads = () => calls.filter((c) => c.path === '/achievements' && c.method === 'GET').length;

/**
 * react-query batches its notifications through `setTimeout(cb, 0)`, so the render
 * carrying a refetched answer is a macrotask behind the request. One tick, never a poll.
 */
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/**
 * Every criterion the API derives from the reader's own rows, and the write that earns
 * it. The list is the coverage claim of this task, stated once: what must not happen is
 * a derived criterion whose write nobody thought about, since that reader goes back to
 * hearing about their unlock a minute later.
 *
 * Two criteria are excused, and only two. `tracked_3m` and `tracked_6m` count days of
 * history: no gesture earns one, so there is nothing to make immediate. `account_created`
 * is true from the very first read, before any write exists to carry it.
 */
const GESTURES: readonly { key: string; path: string; when: string }[] = [
  {
    key: 'first_account',
    path: '/accounts',
    when: 'the first account is created, from the header button of /patrimoine',
  },
  {
    key: 'three_accounts',
    path: '/accounts',
    when: 'a third account is created',
  },
  {
    key: 'account_valued',
    path: '/accounts/a1/balance',
    when: 'a balance is recorded on an account, which is the third write of adding one with a value',
  },
  {
    key: 'accounts_opened_at',
    path: '/accounts/a1',
    when: 'the opening date is filled in on every account whose date the app reads',
  },
  {
    key: 'profile_filled',
    path: '/profile',
    when: 'My Situation is saved in Settings > Profile',
  },
  {
    key: 'category_rule',
    path: '/categories/rules',
    when: 'a rule is created, from Settings > Categories or from the operation dialog',
  },
  {
    key: 'sub_category',
    path: '/categories',
    when: 'a sub-category is created in Settings > Categories',
  },
  {
    key: 'totp_enabled',
    path: '/auth/2fa/enable',
    when: 'the second factor is confirmed with its first code',
  },
  {
    key: 'categorized_10',
    path: '/transactions/t1',
    when: 'a tenth operation is given a category, from the ledger under /patrimoine',
  },
  {
    key: 'categorized_80',
    path: '/transactions/auto-categorize',
    when: 'the rules are replayed over the ledger and carry the share past 80 %',
  },
  {
    key: 'categorized_95',
    path: '/transactions',
    when: 'an operation is typed with its category, taking the share past 95 %',
  },
  {
    key: 'review_passed',
    path: '/course/progress',
    when: 'a missed question is answered right in the review, and the progress is mirrored',
  },
  {
    key: 'life_event',
    path: '/timeline/events',
    when: 'an event is added to the Journey, typed or taken from a suggestion',
  },
  {
    key: 'cushion_set',
    path: '/goals/cushion',
    when: 'the safety cushion is filled in on /objectifs',
  },
];

describe('the table of gestures covers every derived criterion', () => {
  it('names every derived criterion, or excuses it for a written reason', () => {
    const signals = new Set<string>(SIGNAL_KEYS);
    const derived = ALL_KEYS.filter((k) => !signals.has(k));
    // Days of tracking, and the one criterion earned by being here.
    const EXCUSED = ['account_created', 'tracked_3m', 'tracked_6m'];
    const named = new Set(GESTURES.map((g) => g.key));
    expect(derived.filter((k) => !named.has(k) && !EXCUSED.includes(k))).toEqual([]);
    // And nothing in the table that the API does not derive: a signal listed here would
    // claim a coverage its own reporter already had.
    expect(GESTURES.map((g) => g.key).filter((k) => !derived.includes(k))).toEqual([]);
  });

  it('has every gesture write to a route that asks for the answer again', async () => {
    const { achievements } = await freshModules();
    for (const gesture of GESTURES) {
      expect(achievements.movesDerivedCriterion(gesture.path), gesture.key).toBe(true);
      expect(gesture.when.length, gesture.key).toBeGreaterThan(20);
    }
  });

  it('asks for nothing again after the achievements bookkeeping or a session write', async () => {
    const { achievements } = await freshModules();
    // Marking a celebration seen must not send the browser round for a list it has just
    // emptied, and the signal route asks for the answer itself.
    expect(achievements.movesDerivedCriterion('/achievements/seen')).toBe(false);
    expect(achievements.movesDerivedCriterion('/achievements/signal')).toBe(false);
    expect(achievements.movesDerivedCriterion('/achievements')).toBe(false);
    // Signing in mounts the answer fresh; signing out must not fire a read this reader
    // has no right to any more.
    expect(achievements.movesDerivedCriterion('/auth/login')).toBe(false);
    expect(achievements.movesDerivedCriterion('/auth/logout')).toBe(false);
    expect(achievements.movesDerivedCriterion('/auth/me')).toBe(false);
    expect(achievements.movesDerivedCriterion('/auth/sessions/s1')).toBe(false);
  });
});

describe('an accepted write asks for the answer again', () => {
  /** The announcing card, mounted on the one query client a browser holds. */
  async function visit() {
    const mods = await freshModules();
    render(
      <QueryClientProvider client={mods.queryClient}>
        <MemoryRouter>
          <mods.AchievementToasts />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await settle();
    expect(reads()).toBe(1);
    return mods;
  }

  it('asks again after each route of the table, and only once', async () => {
    const { api } = await visit();
    let expected = 1;
    for (const gesture of GESTURES) {
      await act(async () => {
        await api.post(gesture.path, {});
      });
      await settle();
      expected += 1;
      expect(reads(), gesture.key).toBe(expected);
    }
  });

  it('asks for nothing again after a read, nor after a refused write', async () => {
    const { api } = await visit();
    await act(async () => {
      await api.get('/accounts');
    });
    await settle();
    expect(reads()).toBe(1);

    // A refused write changed nothing, so there is nothing to celebrate. This is the
    // demonstration's every gesture: the account is read-only and the API answers 403.
    vi.mocked(fetch).mockImplementationOnce(() =>
      Promise.resolve({
        ok: false,
        status: 403,
        json: () => Promise.resolve({ message: 'La démonstration est en lecture seule' }),
      } as Response),
    );
    await act(async () => {
      await api.post('/accounts', {}).catch(() => {});
    });
    await settle();
    expect(reads()).toBe(1);
  });

  it('does not loop on the route that marks the celebrations seen', async () => {
    earn('first_account');
    const { api } = await visit();
    await act(async () => {
      await api.post('/accounts', {});
    });
    await settle();
    expect(reads()).toBe(2);
    // The card has just been shown, and `markAchievementsSeen` reported it. That write
    // must not carry a read of its own: the list it empties is the one being read.
    expect(calls.some((c) => c.path === '/achievements/seen' && c.method === 'POST')).toBe(true);
    expect(reads()).toBe(2);
  });
});

describe('one gesture earning two criteria of one tier raises a single card', () => {
  /** The cards on screen, read off the region that holds them. */
  const cards = () => [...document.querySelectorAll('[aria-live="polite"] > div')];

  it('folds the second criterion into the card already up', async () => {
    const mods = await freshModules();
    render(
      <QueryClientProvider client={mods.queryClient}>
        <MemoryRouter>
          <mods.AchievementToasts />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await settle();
    expect(cards()).toHaveLength(0);

    // Adding an account with a value is one click and three writes, and the reads they
    // carry arrive one after the other. Tier 1 gains `first_account` on the first, then
    // `account_valued` on the third.
    earn('first_account');
    await act(async () => {
      await mods.api.post('/accounts', {});
    });
    await settle();
    expect(cards()).toHaveLength(1);
    expect(cards()[0]!.textContent).toContain(i18n.t('progress:items.first_account.label'));

    earn('account_valued');
    await act(async () => {
      await mods.api.post('/accounts/a1/balance', { balance: '1000' });
    });
    await settle();

    // One card, not two, and it now counts what the gesture earned instead of naming
    // one of the two.
    expect(cards()).toHaveLength(1);
    expect(cards()[0]!.textContent).toContain(
      i18n.t('progress:toast.group', { count: 2, tier: i18n.t('progress:tiers.1.name') }),
    );
  });

  it('raises one card per tier when two tiers advance', async () => {
    const mods = await freshModules();
    render(
      <QueryClientProvider client={mods.queryClient}>
        <MemoryRouter>
          <mods.AchievementToasts />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await settle();

    // A third account earns tier 2's `three_accounts` beside tier 1's `first_account`
    // on an account restored from a backup. The tier is what a card is about, so this
    // is two of them.
    earn('first_account', 'three_accounts');
    await act(async () => {
      await mods.api.post('/accounts', {});
    });
    await settle();
    expect(cards()).toHaveLength(2);
  });
});
