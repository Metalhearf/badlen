// The achievement catalogue: four tiers the reader climbs by learning the app. Every
// criterion is met by using the app, never by owning a product or by a financial outcome.
//
// The history milestones measure the span the evolution chart can draw: since sign-up, or
// oldest to newest net-worth point, whichever is longer. Imported operations do not move
// it.
//
// A criterion is DERIVED, recomputed from the reader's data on every read, or a SIGNAL,
// a fact only the browser knows (the course lives in the web bundle), reported once.

import { categorizedShare } from '../transactions/categorized-share';

export const TIERS = [1, 2, 3, 4] as const;
export type Tier = (typeof TIERS)[number];

/** Everything the derived criteria need, gathered from the database in one pass. */
export interface Facts {
  accounts: number;
  /** Accounts carrying at least one position or one balance. */
  valuedAccounts: number;
  /** Open accounts whose opening date the app reads (`OPENING_DATE_ACCOUNT_TYPES`). */
  accountsNeedingOpenedAt: number;
  /** Those among them with no date on file yet. */
  accountsMissingOpenedAt: number;
  /** Open accounts, of any type. */
  openAccounts: number;
  transactions: number;
  categorizedTransactions: number;
  categoryRules: number;
  subCategories: number;
  hasInvestorProfile: boolean;
  totpEnabled: boolean;
  /** Course questions missed and brought back for review, and those answered right there since. */
  reviews: number;
  reviewsPassed: number;
  lifeEvents: number;
  hasCushion: boolean;
  /** Days of history: since sign-up, or oldest to newest point, whichever is longer. */
  daysTracked: number;
}

export interface AchievementDef {
  key: string;
  tier: Tier;
  /** Countable criteria expose a bar; `done` follows from current >= target. */
  progress?: (f: Facts) => { current: number; target: number };
  /** Yes/no criteria. Absent on both fields = reported by the client as a signal. */
  done?: (f: Facts) => boolean;
  /**
   * True when the criterion is met only because the reader has nothing to do about it:
   * shown as met, never banked, since an earned line is kept for good
   * (`AchievementsService.build`).
   */
  nothingToDo?: (f: Facts) => boolean;
  /**
   * Counts toward the percentage but never holds a tier back: a theme or a hidden amount is
   * taste, and a reader with accounts and a profile is past the first tier without it.
   */
  cosmetic?: boolean;
}

/** Read off `categorizedShare`, so the badges and the /insights card round alike. */
const categorizedPct = (f: Facts): number =>
  categorizedShare({ categorized: f.categorizedTransactions, total: f.transactions });

const countTo = (target: number, pick: (f: Facts) => number) => (f: Facts) => ({
  current: Math.min(pick(f), target),
  target,
});

export const ACHIEVEMENTS: AchievementDef[] = [
  // Tier 1, taking hold: the first is earned by being here.
  { key: 'account_created', tier: 1, done: () => true },
  { key: 'theme_picked', tier: 1, cosmetic: true },
  { key: 'profile_filled', tier: 1, done: (f) => f.hasInvestorProfile },
  { key: 'first_account', tier: 1, done: (f) => f.accounts >= 1 },
  { key: 'account_valued', tier: 1, done: (f) => f.valuedAccounts >= 1 },
  { key: 'course_first_section', tier: 1 },
  { key: 'pyramid_visited', tier: 1 },

  { key: 'three_accounts', tier: 2, progress: countTo(3, (f) => f.accounts) },
  { key: 'categorized_10', tier: 2, progress: countTo(10, (f) => f.categorizedTransactions) },
  { key: 'privacy_tried', tier: 2, cosmetic: true },
  { key: 'concept_read', tier: 2 },
  { key: 'tool_used', tier: 2 },
  { key: 'tracked_3m', tier: 2, progress: countTo(90, (f) => f.daysTracked) },
  { key: 'course_chapter_1', tier: 2 },
  {
    key: 'review_passed',
    tier: 2,
    // Read off the stored course progress, not signalled: a reader who never missed a
    // question has nothing to review, and nobody should be nudged into a wrong answer.
    done: (f) => f.reviews === 0 || f.reviewsPassed >= 1,
    nothingToDo: (f) => f.reviews === 0,
  },
  { key: 'life_event', tier: 2, done: (f) => f.lifeEvents >= 1 },

  { key: 'totp_enabled', tier: 3, done: (f) => f.totpEnabled },
  { key: 'category_rule', tier: 3, done: (f) => f.categoryRules >= 1 },
  { key: 'sub_category', tier: 3, done: (f) => f.subCategories >= 1 },
  { key: 'categorized_80', tier: 3, progress: (f) => ({ current: categorizedPct(f), target: 80 }) },
  {
    key: 'accounts_opened_at',
    tier: 3,
    // Only the accounts whose date the app reads (PEA and life-insurance tax switches,
    // a loan's schedule). A reader owning none has nothing to date: shown as met, not
    // banked, so it does not stay ticked beside a later undated loan.
    done: (f) => f.openAccounts >= 1 && f.accountsMissingOpenedAt === 0,
    nothingToDo: (f) => f.accountsNeedingOpenedAt === 0,
    progress: (f) => ({
      current: f.accountsNeedingOpenedAt - f.accountsMissingOpenedAt,
      target: f.accountsNeedingOpenedAt,
    }),
  },
  { key: 'course_chapters_4', tier: 3 },
  // Set up, never filled: reaching the amount would be a financial outcome.
  { key: 'cushion_set', tier: 3, done: (f) => f.hasCushion },

  // Tier 4, expert. No "perfect quiz": answers are explained on the spot.
  { key: 'course_done', tier: 4 },
  { key: 'categorized_95', tier: 4, progress: (f) => ({ current: categorizedPct(f), target: 95 }) },
  { key: 'tracked_6m', tier: 4, progress: countTo(180, (f) => f.daysTracked) },
  { key: 'data_exported', tier: 4 },
];

/** Keys the client (or the data export) may report; derived unlocks are refused. */
export const SIGNAL_KEYS: ReadonlySet<string> = new Set(
  ACHIEVEMENTS.filter((a) => !a.done && !a.progress).map((a) => a.key),
);
