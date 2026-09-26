// The achievement catalogue: four tiers the reader climbs by learning the app.
//
// Nothing here can block someone: every criterion is satisfied by using the app, never
// by owning a given product and never by a financial outcome, which cannot be met on
// demand and would read as a reproach inside an all-or-nothing tier.
//
// The history milestones measure the span the evolution chart can actually draw:
// whichever is longer between the time since sign-up and the distance from the oldest
// recorded net-worth point to the newest. Importing statements does not move it, because
// no operation is read when the curve is built. What reaches back is `SnapshotsService`,
// which backfills price history for the lines a source can price and values them from
// the day they entered the portfolio.
//
// A criterion is either DERIVED, recomputed from the reader's own data on every read so
// it cannot drift, or a SIGNAL: a fact only the browser knows, reported once and stored.
// Course criteria are signals because the course text, its section counts and its quiz
// answers live in the web bundle.

import { categorizedShare } from '../transactions/categorized-share';

export const TIERS = [1, 2, 3, 4] as const;
export type Tier = (typeof TIERS)[number];

/** Everything the derived criteria need, gathered from the database in one pass. */
export interface Facts {
  accounts: number;
  /** Accounts carrying at least one position or one balance. */
  valuedAccounts: number;
  /** Open accounts of a type whose opening date the application reads
   * (`OPENING_DATE_ACCOUNT_TYPES`), the denominator the reader is shown. Closed ones
   * are left out: their date is often unknown, and it drives nothing. */
  accountsNeedingOpenedAt: number;
  /** Those among them with no date on file yet. */
  accountsMissingOpenedAt: number;
  /** Open accounts, of any type. Only the criterion below reads it, and only to know
   * the reader owns an account at all. */
  openAccounts: number;
  transactions: number;
  categorizedTransactions: number;
  categoryRules: number;
  subCategories: number;
  hasInvestorProfile: boolean;
  totpEnabled: boolean;
  /** Days of net-worth history available: the time since sign-up, or the span from
   * the oldest recorded point to the newest, whichever of the two is longer. */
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
   * True when the criterion is met only because the reader has nothing to do about it.
   * Shown as met, and deliberately never banked.
   *
   * An earned line is kept for good (see `AchievementsService.build`), so a criterion
   * vacuously true today would hold through the day the reader owns something and leaves
   * it undone. Nothing is revoked by leaving it unbanked: there was never a gesture to
   * take back, and the line reads as met right up to the moment there is something to do.
   */
  nothingToDo?: (f: Facts) => boolean;
}

/**
 * Share of categorized transactions, read off the one place that decides it.
 *
 * These two badges and the completeness card of /insights measure the same filing, and
 * they used to round it apart: 79,6 % showed as "80 %" on the card while the 80 % badge
 * sat unearned at 79/80. `categorizedShare` now answers both, and says why it floors.
 */
const categorizedPct = (f: Facts): number =>
  categorizedShare({ categorized: f.categorizedTransactions, total: f.transactions });

const countTo = (target: number, pick: (f: Facts) => number) => (f: Facts) => ({
  current: Math.min(pick(f), target),
  target,
});

export const ACHIEVEMENTS: AchievementDef[] = [
  // Tier 1 — taking hold. Deliberately trivial: the first one is already earned
  // by being here, and the rest are a few clicks.
  { key: 'account_created', tier: 1, done: () => true },
  { key: 'theme_picked', tier: 1 },
  { key: 'profile_filled', tier: 1, done: (f) => f.hasInvestorProfile },
  { key: 'first_account', tier: 1, done: (f) => f.accounts >= 1 },
  { key: 'account_valued', tier: 1, done: (f) => f.valuedAccounts >= 1 },
  { key: 'course_first_section', tier: 1 },
  { key: 'pyramid_visited', tier: 1 },

  // Tier 2 — steering. Real use of the daily surfaces.
  { key: 'three_accounts', tier: 2, progress: countTo(3, (f) => f.accounts) },
  { key: 'categorized_10', tier: 2, progress: countTo(10, (f) => f.categorizedTransactions) },
  { key: 'privacy_tried', tier: 2 },
  { key: 'concept_read', tier: 2 },
  { key: 'tool_used', tier: 2 },
  { key: 'tracked_3m', tier: 2, progress: countTo(90, (f) => f.daysTracked) },
  { key: 'course_chapter_1', tier: 2 },

  // Tier 3 — command. Hygiene and the features that repay some effort.
  { key: 'totp_enabled', tier: 3, done: (f) => f.totpEnabled },
  { key: 'category_rule', tier: 3, done: (f) => f.categoryRules >= 1 },
  { key: 'sub_category', tier: 3, done: (f) => f.subCategories >= 1 },
  { key: 'categorized_80', tier: 3, progress: (f) => ({ current: categorizedPct(f), target: 80 }) },
  {
    key: 'accounts_opened_at',
    tier: 3,
    // Only the accounts whose date the application reads: the PEA and life-insurance tax
    // switches, and the month a loan's schedule starts from. Asking every open account
    // would demand the opening day of a crypto wallet or a passbook and hold a reader who
    // does not know it short of the tier for good.
    //
    // `openAccounts >= 1` measures a different population on purpose: a reader owning
    // none of the three has nothing to date, and the line reads as met once they own any
    // account. Requiring one of the three would be a criterion met by buying a product.
    done: (f) => f.openAccounts >= 1 && f.accountsMissingOpenedAt === 0,
    // And that reader has not earned it, so it is not banked. Without this the line is
    // taken for good on the first current account, and the day a loan arrives it sits
    // ticked next to an undated loan the reader can see on their own accounts page.
    nothingToDo: (f) => f.accountsNeedingOpenedAt === 0,
    progress: (f) => ({
      current: f.accountsNeedingOpenedAt - f.accountsMissingOpenedAt,
      target: f.accountsNeedingOpenedAt,
    }),
  },
  { key: 'course_chapters_4', tier: 3 },

  // Tier 4 — expert. Reachable, but not in a weekend. No "perfect quiz" here: the
  // answers are changeable and explained on the spot, so it would prove nothing.
  { key: 'course_done', tier: 4 },
  { key: 'categorized_95', tier: 4, progress: (f) => ({ current: categorizedPct(f), target: 95 }) },
  { key: 'tracked_6m', tier: 4, progress: countTo(180, (f) => f.daysTracked) },
  { key: 'data_exported', tier: 4 },
];

/** Keys the client (or another route, for the data export) may report. Anything
 * else is refused, so the endpoint cannot be used to hand out derived unlocks. */
export const SIGNAL_KEYS: ReadonlySet<string> = new Set(
  ACHIEVEMENTS.filter((a) => !a.done && !a.progress).map((a) => a.key),
);
