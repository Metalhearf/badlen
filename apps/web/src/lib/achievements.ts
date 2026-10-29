import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { onApiWrite } from './apiWrites';
import { DEMO_SAMPLE_ACHIEVEMENTS, demoSampleAhead } from './courseProgress';
import { isDemoSession } from './demoSession';
import { queryClient } from './queryClient';
import { qk } from './queryKeys';
import { readStoredJson, removeStored, writeStoredJson } from './storage';
import { ACCOUNTS_OPERATIONS_PATH, ACCOUNTS_PATH } from './wealthAddress';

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
export const ACHIEVEMENTS_KEY = qk.achievements();

// Criteria a demo visitor earns during their visit. The demo account is read-only, so the
// API stores none of them; keeping them here means what the visitor just did still ticks,
// without inventing anything about the seeded data itself.
const DEMO_SIGNALS_KEY = 'badlen:demo:signals';

/** Set once the first-run card is dismissed by hand. Lives here so resetting the
 * path can bring the card back. */
export const ONBOARDING_DISMISSED_KEY = 'badlen:onboarding:dismissed';
const OPEN_TIERS_KEY = 'badlen:progress:openTiers';

/**
 * The ticks this page has earned and no card has announced yet.
 *
 * In memory, and deliberately not beside the ticks themselves in `localStorage`: `unseen`
 * means "has just happened", and a stored list would greet a visitor who reloads with the
 * whole visit again.
 *
 * It exists because the API sends the demonstration an empty `unseen` and always will,
 * that list being computed from rows the shared account may not have. So the celebration a
 * criterion earns has to be raised here, from the same gesture that ticks it.
 */
const demoUnseen = new Set<string>();

function readDemoSignals(): Set<string> {
  const parsed = readStoredJson(DEMO_SIGNALS_KEY);
  return new Set(
    Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : [],
  );
}

/**
 * Ticks a criterion for the read-only demonstration, in the browser, since the API will
 * not store one for it.
 *
 * `signalAchievement` comes here by itself, without asking the API first. It is exported
 * for the one criterion the browser does not report: the export route answers the
 * demonstration with its file while writing no row, so nothing reports that one.
 *
 * The refetch belongs here and not at the call sites: this store is invisible to the query
 * cache, so a tick nobody invalidates after reads as a criterion that never unlocks.
 */
export function rememberDemoAchievement(key: string, announce = true): void {
  if (announce) demoUnseen.add(key);
  const all = readDemoSignals();
  all.add(key);
  // Private mode: the tick simply will not survive a reload.
  writeStoredJson(DEMO_SIGNALS_KEY, [...all]);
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
    // The celebration too, and not only the tick: the API's list is empty for this account
    // and cannot be anything else. Narrowed to the ticks actually being folded in, because
    // a card naming a criterion the screen behind it still shows as grey is worse than no
    // card.
    unseen: [...new Set([...data.unseen, ...[...demoUnseen].filter((k) => keys.has(k))])],
  };
}

export function useAchievements() {
  return useQuery({
    queryKey: ACHIEVEMENTS_KEY,
    // Folded in while the data is being produced, not as a render-time transform: the
    // store the ticks live in is invisible to the query cache, so remembering one would
    // leave the cached answer untouched and nothing would re-render.
    queryFn: async () => {
      const data = await api.get<AchievementsData>('/achievements');
      if (!isDemoSession()) return data;
      const signals = readDemoSignals();
      if (demoSampleAhead()) for (const key of DEMO_SAMPLE_ACHIEVEMENTS) signals.add(key);
      return withDemoSignals(data, signals);
    },
    staleTime: 60_000,
  });
}

/**
 * Whether a write to this path can move a criterion the API derives from the reader's own
 * rows.
 *
 * Written as a refusal and not as a list of the routes that count: the derived criteria
 * are recomputed from the stored rows on every read, so no gesture reports them, and a
 * list of the writes that can earn one would be a list to keep. The default is therefore
 * "ask again", and the only writes named here are the ones where asking is wrong:
 *
 * - the achievements' own bookkeeping, which already asks for the answer again itself.
 * - the session routes: signing in mounts the answer fresh, and signing out must not fire
 *   a read the reader has no right to any more. `/auth/2fa/` is the exception, enabling
 *   the second factor earning `totp_enabled` on the spot.
 *
 * Everything else asks again, including writes that cannot possibly move a criterion. That
 * costs one read after a gesture the reader just made by hand, and it is the price of a
 * rule nobody has to maintain.
 */
export function movesDerivedCriterion(path: string): boolean {
  if (path.startsWith('/achievements')) return false;
  if (path.startsWith('/auth/') && !path.startsWith('/auth/2fa/')) return false;
  return true;
}

// The one subscription, taken when this module loads, which is as soon as the application
// shell does. Refetching rather than reading the answer differently: `useAchievements`
// holds a minute of `staleTime` on purpose, and an invalidation is how a fact of the
// browser's own gets past that without undoing it.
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
 * purpose (gamification must never break a page).
 *
 * `announce: false` records it already seen, for a fact the reader did not just do:
 * progress that came from another device, or the demo's sample.
 *
 * The demonstration keeps its tick without sending anything. A read-only account can only
 * be refused, and catching the 403 would spend a round trip per criterion and fill the
 * console of the account the project shows itself with.
 */
export function signalAchievement(key: SignalKey, { announce = true } = {}): void {
  if (sent.has(key)) return;
  sent.add(key);
  if (isDemoSession()) {
    rememberDemoAchievement(key, announce);
    return;
  }
  void api
    .post('/achievements/signal', { key })
    .then(() => (announce ? undefined : api.post('/achievements/seen', { keys: [key] })))
    .then(() => queryClient.invalidateQueries({ queryKey: ACHIEVEMENTS_KEY }))
    .catch(() => {
      // Offline, or a restarting API: retry on the next page load.
      sent.delete(key);
    });
}

/**
 * Tells the API the celebrations it listed have been shown, so they never come back.
 *
 * The demonstration's own pending ticks are dropped here and nothing is sent, the shared
 * account being refused this route like every other write. Forgetting them is what keeps
 * the card from being raised a second time by the next read.
 */
export function markAchievementsSeen(keys: string[]): void {
  for (const key of keys) demoUnseen.delete(key);
  if (isDemoSession()) return;
  void api.post('/achievements/seen', { keys }).catch(() => {
    // Nothing to do: the celebration was shown, and the next read will retry.
  });
}

/**
 * Starts the path over. The API forgets the recorded unlocks; the criteria read from the
 * user's own data are earned again on the next read, so nobody can end up owing a step
 * they have no way to redo. The browser-side leftovers go too.
 */
export async function resetAchievements(): Promise<void> {
  await api.del('/achievements');
  sent.clear();
  // Including the celebrations still owed: the criteria they name are being taken
  // back, and a card congratulating the reader for one of them on the very next read
  // would be the reset announcing itself as an unlock.
  demoUnseen.clear();
  for (const key of [DEMO_SIGNALS_KEY, ONBOARDING_DISMISSED_KEY, OPEN_TIERS_KEY]) {
    removeStored(key);
  }
  await queryClient.invalidateQueries({ queryKey: ACHIEVEMENTS_KEY });
}

/**
 * Where to go to earn each achievement. No page is ever hidden or locked, so the nudge is
 * a link rather than a gate. Criteria met by time, or from a menu that is always at hand,
 * get no link.
 */
export const ACHIEVEMENT_LINKS: Record<string, string> = {
  theme_picked: '/reglages/apparence',
  profile_filled: '/reglages',
  first_account: '/ajouter',
  account_valued: ACCOUNTS_PATH,
  course_first_section: '/apprendre',
  pyramid_visited: '/apprendre/pyramide',
  three_accounts: '/ajouter',
  // The three categorisation criteria are met on the ledger of operations.
  categorized_10: ACCOUNTS_OPERATIONS_PATH,
  concept_read: '/apprendre/concepts',
  tool_used: '/outils',
  course_chapter_1: '/apprendre',
  review_passed: '/apprendre/revision',
  life_event: '/parcours',
  totp_enabled: '/reglages/securite',
  // Both criteria are met in the settings tab that now holds the rules and the tree;
  // /categories is gone and only redirects there.
  category_rule: '/reglages/categories',
  sub_category: '/reglages/categories',
  categorized_80: ACCOUNTS_OPERATIONS_PATH,
  accounts_opened_at: ACCOUNTS_PATH,
  course_chapters_4: '/apprendre',
  cushion_set: '/objectifs',
  course_done: '/apprendre',
  categorized_95: ACCOUNTS_OPERATIONS_PATH,
  data_exported: '/reglages/donnees',
};
