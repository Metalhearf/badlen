import { useQuery } from '@tanstack/react-query';
import { ApiError, api } from './api';
import { onApiWrite } from './apiWrites';
import { queryClient } from './queryClient';
import { useAuth } from '../auth/AuthProvider';
import { ACCOUNTS_OPERATIONS_PATH } from '../components/accounts/categories';

/** One criterion, as the API resolves it. Labels live in the `progress` locale. */
export interface AchievementState {
  key: string;
  tier: number;
  done: boolean;
  unlockedAt: string | null;
  /** Countable criteria only: fills a small bar next to the label. */
  current?: number;
  target?: number;
}

export interface TierState {
  tier: number;
  done: number;
  total: number;
  complete: boolean;
  /** False while an earlier tier is unfinished. Informational: a later tier is
   * never closed, its achievements can be earned in any order. */
  open: boolean;
  achievements: AchievementState[];
}

export interface AchievementsData {
  tiers: TierState[];
  reachedTier: number;
  done: number;
  total: number;
  pct: number;
  unseen: string[];
}

/** The query key this module owns, named so a test can wait on the answer being asked
 * for again, and so the reset below can take back what it has just undone. */
export const ACHIEVEMENTS_KEY = ['achievements'] as const;

// Criteria a demo visitor earns during their visit. The demo account is read-only, so
// the API stores none of them — it refuses the signal outright, and the one route that
// would record a fact of its own returns without writing; keeping them here means what
// the visitor just did still ticks, without inventing anything about the seeded data
// itself.
const DEMO_SIGNALS_KEY = 'badlen:demo:signals';

/** Set once the first-run card is dismissed by hand. Lives here so resetting the
 * path can bring the card back. */
export const ONBOARDING_DISMISSED_KEY = 'badlen:onboarding:dismissed';
const OPEN_TIERS_KEY = 'badlen:progress:openTiers';

/**
 * The ticks this page has earned and no card has announced yet.
 *
 * In memory, and deliberately not beside the ticks themselves in `localStorage`: `unseen`
 * means "has just happened". A visitor who reloads the page has already been congratulated
 * for what they did before it, and a stored list would greet them with the whole visit
 * again, every time.
 *
 * It exists because the API sends the demonstration an empty `unseen` and always will: the
 * list is computed from the `UserAchievement` rows whose `seenAt` is null, and the shared
 * account has no rows at all, since nothing may be written for it. So the celebration a
 * criterion earns has to be raised right here, from the same gesture that ticks it.
 */
const demoUnseen = new Set<string>();

function readDemoSignals(): Set<string> {
  try {
    const raw = localStorage.getItem(DEMO_SIGNALS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return new Set(
      Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : [],
    );
  } catch {
    return new Set();
  }
}

/**
 * Ticks a criterion for the read-only demonstration, in the browser, since the API will
 * not store one for it.
 *
 * `signalAchievement` comes here by itself, from the 403 the demonstration gets on `POST
 * /achievements/signal`. It is exported for the one criterion the browser does not
 * report: `data_exported` is recorded by the export route, and that route answers the
 * demonstration with its file while deliberately writing no row for it, so there is no
 * refusal to catch and the visitor who has just taken the backup would watch the
 * milestone that names it stay grey.
 *
 * The refetch belongs here and not at the call sites: this store is invisible to the
 * query cache, so a tick nobody invalidates after sits unseen until the next navigation,
 * which reads as a criterion that never unlocks.
 */
export function rememberDemoAchievement(key: string): void {
  demoUnseen.add(key);
  const all = readDemoSignals();
  all.add(key);
  try {
    localStorage.setItem(DEMO_SIGNALS_KEY, JSON.stringify([...all]));
  } catch {
    // Private mode: the tick simply will not survive a reload.
  }
  void queryClient.invalidateQueries({ queryKey: ACHIEVEMENTS_KEY });
}

/** Folds the visitor's own actions into the response, then recomputes the counts. */
function withDemoSignals(data: AchievementsData, keys: Set<string>): AchievementsData {
  if (!keys.size) return data;
  const tiers = data.tiers.map((t) => {
    const achievements = t.achievements.map((a) =>
      a.done || !keys.has(a.key) ? a : { ...a, done: true },
    );
    const done = achievements.filter((a) => a.done).length;
    return { ...t, achievements, done, complete: done === achievements.length };
  });
  let reachedTier = 0;
  for (const t of tiers) {
    t.open = t.tier === 1 || reachedTier >= t.tier - 1;
    if (t.complete && reachedTier === t.tier - 1) reachedTier = t.tier;
  }
  const done = tiers.reduce((n, t) => n + t.done, 0);
  return {
    ...data,
    tiers,
    reachedTier,
    done,
    pct: data.total ? Math.round((done / data.total) * 100) : 0,
    // The celebration too, and not only the tick. The API's own list is empty for this
    // account and cannot be anything else, so a visitor who had just earned a criterion
    // watched it go green in silence while every other account gets a card for it.
    //
    // Narrowed to the ticks actually being folded in: a card naming a criterion the
    // screen behind it still shows as grey is worse than no card, and the two lists
    // part company on a browser that accepted one write into the store and refused
    // the next.
    unseen: [...new Set([...data.unseen, ...[...demoUnseen].filter((k) => keys.has(k))])],
  };
}

export function useAchievements() {
  const { user } = useAuth();
  const isDemo = user?.isDemo ?? false;
  return useQuery({
    queryKey: ACHIEVEMENTS_KEY,
    // The demo account earns nothing server-side: its criteria are evaluated
    // against its real seeded data, and this visit's own clicks are folded in
    // here. It has to happen while the data is being produced, not as a
    // render-time transform: the store the ticks live in is invisible to the
    // query cache, so remembering one (the 403 branch below) would leave the
    // cached answer untouched, nothing would re-render, and what the visitor
    // just did would stay hidden until the next navigation or reload.
    queryFn: async () => {
      const data = await api.get<AchievementsData>('/achievements');
      return isDemo ? withDemoSignals(data, readDemoSignals()) : data;
    },
    staleTime: 60_000,
  });
}

/**
 * Whether a write to this path can move a criterion the API derives from the reader's
 * own rows.
 *
 * Written as a refusal and not as a list of the routes that count, on purpose. Fourteen
 * of the twenty-four criteria are derived — accounts owned and valued, the share of
 * operations categorised, a category rule, a sub-category, the investor profile, the
 * second factor — and they are recomputed from the stored rows on every read, so no
 * gesture reports them and nothing in the browser knows one has just been earned. A
 * list of the writes that can earn one would be a list to keep, and the eleventh route
 * added next year would be the one nobody remembered: the reader would go back to
 * learning about their unlock a minute later, on another page. The default is therefore
 * "ask again", and the only writes named here are the ones where asking is wrong or
 * pointless:
 *
 * - the achievements' own bookkeeping. `signalAchievement` already asks for the answer
 *   again itself, marking a celebration seen must not send the browser round a second
 *   time for a list it has just emptied, and starting the path over ends with an
 *   invalidation of its own.
 * - the session routes. Signing in mounts the answer fresh, and signing out (or
 *   deleting the account) must not fire a read the reader has no right to any more.
 *   `/auth/2fa/` is the exception, and the one derived criterion under `/auth`:
 *   enabling the second factor earns `totp_enabled` on the spot.
 *
 * Everything else asks again, including a handful of writes that cannot possibly move a
 * criterion (a goal, a preference, an API key). That costs one read of an answer the
 * page already holds, after a gesture the reader has just made by hand, and it is the
 * price of a rule nobody has to maintain.
 */
export function movesDerivedCriterion(path: string): boolean {
  if (path.startsWith('/achievements')) return false;
  if (path.startsWith('/auth/') && !path.startsWith('/auth/2fa/')) return false;
  return true;
}

// The one subscription, taken when this module loads, which is as soon as the
// application shell does: `AppLayout` imports the announcing card from here.
//
// Refetching rather than reading the answer differently: `useAchievements` holds a
// minute of `staleTime`, deliberately, because that answer is asked for by every screen
// carrying the progress block and re-reading it on every render would be a query per
// breath. An invalidation is how a fact of the browser's own gets past that without
// undoing it.
onApiWrite((path) => {
  if (!movesDerivedCriterion(path)) return;
  void queryClient.invalidateQueries({ queryKey: ACHIEVEMENTS_KEY });
});

/** Facts the API cannot observe on its own; the server refuses anything else. */
export type SignalKey =
  | 'theme_picked'
  | 'privacy_tried'
  | 'pyramid_visited'
  | 'concept_read'
  | 'tool_used'
  | 'course_first_section'
  | 'course_chapter_1'
  | 'course_chapters_4'
  | 'course_done';

const sent = new Set<SignalKey>();

/**
 * Reports a client-only fact, at most once per page load: the server keeps the
 * first date, so repeating it would only add noise. Failures are swallowed on
 * purpose (the demo account is read-only, and gamification must never break a
 * page).
 */
export function signalAchievement(key: SignalKey): void {
  if (sent.has(key)) return;
  sent.add(key);
  void api
    .post('/achievements/signal', { key })
    .then(() => queryClient.invalidateQueries({ queryKey: ACHIEVEMENTS_KEY }))
    .catch((err: unknown) => {
      // The read-only demo account cannot be written to: keep the tick locally so
      // the visitor still sees what they just did.
      if (err instanceof ApiError && err.status === 403) {
        rememberDemoAchievement(key);
        return;
      }
      // Anything else (offline, restarting API): retry on the next page load.
      sent.delete(key);
    });
}

/**
 * Tells the API the celebrations it listed have been shown, so they never come back.
 *
 * The demonstration's own pending ticks are dropped here rather than reported: the
 * shared account is refused this route like every other write, and the list they were
 * added to lives in this module. Forgetting them is what keeps the card from being
 * raised a second time by the next read, which the announcing component's own memory
 * only covers for as long as it stays mounted.
 */
export function markAchievementsSeen(keys: string[]): void {
  for (const key of keys) demoUnseen.delete(key);
  void api.post('/achievements/seen', { keys }).catch(() => {
    // Nothing to do: the celebration was shown, and the next read will retry. The
    // demonstration is refused outright and has nothing left to retry for.
  });
}

/**
 * Starts the path over. The API forgets the recorded unlocks; the criteria read
 * from the user's own data are simply earned again on the next read, so nobody can
 * end up owing a step they have no way to redo. The browser-side leftovers go too:
 * the dismissed first-run card comes back, and the folded tiers return to their
 * default.
 */
export async function resetAchievements(): Promise<void> {
  await api.del('/achievements');
  sent.clear();
  // Including the celebrations still owed: the criteria they name are being taken
  // back, and a card congratulating the reader for one of them on the very next read
  // would be the reset announcing itself as an unlock.
  demoUnseen.clear();
  for (const key of [DEMO_SIGNALS_KEY, ONBOARDING_DISMISSED_KEY, OPEN_TIERS_KEY]) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Nothing to clean up in private mode.
    }
  }
  await queryClient.invalidateQueries({ queryKey: ACHIEVEMENTS_KEY });
}

/**
 * Where to go to earn each achievement. No page is ever hidden or locked (someone
 * evaluating the app should see everything it does on day one), so the nudge is a
 * link rather than a gate. Criteria met by time, or from a menu that is always at
 * hand, get no link.
 */
export const ACHIEVEMENT_LINKS: Record<string, string> = {
  theme_picked: '/reglages/apparence',
  profile_filled: '/reglages',
  first_account: '/ajouter',
  account_valued: '/patrimoine',
  course_first_section: '/apprendre',
  pyramid_visited: '/apprendre/pyramide',
  three_accounts: '/ajouter',
  // The three categorisation criteria are met on the ledger of operations, which left
  // /transactions for a rail entry under /patrimoine. The old address only redirects there,
  // and a nudge is a link the reader clicks: pointing it at a redirect would cost them a
  // hop for nothing.
  categorized_10: ACCOUNTS_OPERATIONS_PATH,
  concept_read: '/apprendre/concepts',
  tool_used: '/outils',
  course_chapter_1: '/apprendre',
  totp_enabled: '/reglages/securite',
  // Both criteria are met in the settings tab that now holds the rules and the tree;
  // /categories is gone and only redirects there.
  category_rule: '/reglages/categories',
  sub_category: '/reglages/categories',
  categorized_80: ACCOUNTS_OPERATIONS_PATH,
  accounts_opened_at: '/patrimoine',
  course_chapters_4: '/apprendre',
  course_done: '/apprendre',
  categorized_95: ACCOUNTS_OPERATIONS_PATH,
  data_exported: '/reglages/donnees',
};
