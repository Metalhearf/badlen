import type { AchievementsData } from '../lib/achievements';

/**
 * The real tier layout of `apps/api/src/achievements/registry.ts`: 7, 9, 7 and 4
 * criteria, with the target of each countable one. The exact sizes matter to the
 * tests that read the progression screen, because the uneven tiers are half the
 * reason the per-tier fraction came off it.
 *
 * A copy of a list that lives in the other workspace, so it can drift. It does not:
 * `apps/api/src/achievements/signal-callers.test.ts` reads this file and fails when
 * the two stop agreeing, key by key, tier by tier and target by target.
 */
const TIERS: readonly (readonly { key: string; target?: number; cosmetic?: true }[])[] = [
  [
    { key: 'account_created' },
    { key: 'theme_picked', cosmetic: true },
    { key: 'profile_filled' },
    { key: 'first_account' },
    { key: 'account_valued' },
    { key: 'course_first_section' },
    { key: 'pyramid_visited' },
  ],
  [
    { key: 'three_accounts', target: 3 },
    { key: 'categorized_10', target: 10 },
    { key: 'privacy_tried', cosmetic: true },
    { key: 'concept_read' },
    { key: 'tool_used' },
    { key: 'tracked_3m', target: 90 },
    { key: 'course_chapter_1' },
    { key: 'review_passed' },
    { key: 'life_event' },
  ],
  [
    { key: 'totp_enabled' },
    { key: 'category_rule' },
    { key: 'sub_category' },
    { key: 'categorized_80', target: 80 },
    { key: 'accounts_opened_at' },
    { key: 'course_chapters_4' },
    { key: 'cushion_set' },
  ],
  [
    { key: 'course_done' },
    { key: 'categorized_95', target: 95 },
    { key: 'tracked_6m', target: 180 },
    { key: 'data_exported' },
  ],
];

/**
 * The `/achievements` payload for a given set of earned criteria, counts and tier
 * flags derived exactly as the API derives them. Anything not listed is unearned,
 * so `achievementsFixture([])` is the account that has done nothing at all.
 * `counts` fills the partial progress of a countable criterion.
 */
export function achievementsFixture(
  doneKeys: readonly string[] = [],
  counts: Readonly<Record<string, number>> = {},
): AchievementsData {
  const earned = new Set(doneKeys);
  const tiers = TIERS.map((criteria, i) => {
    const tier = i + 1;
    const achievements = criteria.map(({ key, target, cosmetic }) => {
      const done = earned.has(key);
      return {
        key,
        tier,
        done,
        unlockedAt: done ? '2026-07-30T00:00:00.000Z' : null,
        ...(cosmetic ? { cosmetic } : {}),
        ...(target === undefined ? {} : { target, current: done ? target : (counts[key] ?? 0) }),
      };
    });
    const done = achievements.filter((a) => a.done).length;
    return {
      tier,
      done,
      total: criteria.length,
      complete: done === criteria.length,
      open: true,
      achievements,
    };
  });

  let reachedTier = 0;
  for (const t of tiers) {
    const passed = t.achievements.every((a) => a.done || a.cosmetic);
    if (passed && reachedTier === t.tier - 1) reachedTier = t.tier;
  }

  const done = tiers.reduce((n, t) => n + t.done, 0);
  const total = tiers.reduce((n, t) => n + t.total, 0);
  return {
    tiers,
    reachedTier,
    done,
    total,
    pct: total ? Math.round((done / total) * 100) : 0,
    unseen: [],
  };
}

/** Every criterion of every tier: the account that has earned the lot. */
export const ALL_KEYS = TIERS.flatMap((criteria) => criteria.map((c) => c.key));

/** The seven criteria of tier 1, i.e. the "one tier fully completed" state. */
export const TIER_1_KEYS = TIERS[0]!.map((c) => c.key);

/**
 * The ten criteria the registry marks as SIGNALS: facts nobody can derive from the
 * stored rows, so each one exists only because a caller reports it. Kept identical to
 * `SIGNAL_KEYS` by the same guard that keeps the layout above honest.
 */
export const SIGNAL_KEYS = [
  'theme_picked',
  'course_first_section',
  'pyramid_visited',
  'privacy_tried',
  'concept_read',
  'tool_used',
  'course_chapter_1',
  'course_chapters_4',
  'course_done',
  'data_exported',
] as const;
