import type { Locale, TimeWindow } from '@badlen/shared';
import type { TransactionFilters } from './transactionFilters';

/**
 * Every query key the app reads or expires, minted here. Spelled at the call site, a
 * misspelling mints a cache entry nobody reads and no write expires, and nothing anywhere
 * says so.
 *
 * Each family is one function whose arguments are optional as a whole: `qk.dashboard()`
 * is the family, which is what `invalidateQueries` matches on, and `qk.dashboard(w, c,
 * s)` is the one answer a hook reads. The two cannot drift apart, because the second is
 * the first with its arguments appended.
 */
export const qk = {
  accountDeletion: () => ['account-deletion'] as const,
  // A string and not a `TimeWindow` on the three families below: the period these
  // screens are set to can also be two days the reader typed, which `periodKey` spells
  // (`lib/period.ts`).
  accountPerformance: (...rest: [] | [accountId: string, period: string]) =>
    ['accountPerformance', ...rest] as const,
  accountVariations: (...rest: [] | [window: TimeWindow]) =>
    ['accountVariations', ...rest] as const,
  accounts: () => ['accounts'] as const,
  achievements: () => ['achievements'] as const,
  notifications: () => ['notifications'] as const,
  adminSettings: () => ['admin-settings'] as const,
  adminUsers: () => ['admin-users'] as const,
  adminQuotes: () => ['admin-quotes'] as const,
  analytics: (
    ...rest:
      | []
      | ['evolution', lang: Locale]
      | ['performance', lang: Locale, benchmark: string]
      | ['projections', rate: number, ownMilestone: string]
  ) => ['analytics', ...rest] as const,
  apiKeys: () => ['api-keys'] as const,
  shareLinks: () => ['share-links'] as const,
  authConfig: () => ['auth-config'] as const,
  balances: (...rest: [] | [accountId: string]) => ['balances', ...rest] as const,
  budget: (
    ...rest:
      | []
      // A string and not a `TimeWindow`: the budget has a vocabulary of its own, `6m` and
      // `custom` included, and no other route answers either.
      | [
          window: string,
          accountId: string,
          monthAligned: boolean,
          start: string,
          end: string,
          lang: Locale,
        ]
      | ['series', months: number, accountId: string]
      | ['1y', 'all', 'projections']
  ) => ['budget', ...rest] as const,
  categories: (...rest: [] | ['rules'] | ['summary', period: string]) =>
    ['categories', ...rest] as const,
  contributionsEstimate: (...rest: [] | [accountId: string]) =>
    ['contributions-estimate', ...rest] as const,
  bankSync: (...rest: [] | ['banks', country: string]) => ['bank-sync', ...rest] as const,
  credentials: () => ['credentials'] as const,
  dashboard: (
    ...rest:
      | []
      | [period: string, category: string, composition: boolean, firstPointOnly?: boolean]
      | [window: '7d', 'all']
  ) => ['dashboard', ...rest] as const,
  fees: () => ['fees'] as const,
  goals: () => ['goals'] as const,
  /** Never fetched: what a half-written letter is parked under while its tab is away. */
  handOverDraft: () => ['hand-over-draft'] as const,
  handOver: () => ['hand-over'] as const,
  insights: (...rest: [] | [lang: Locale]) => ['insights', ...rest] as const,
  movements: (...rest: [] | [accountIds: readonly string[], limit: number, filters?: unknown]) =>
    ['movements', ...rest] as const,
  position: (...rest: [] | [holdingId: string]) => ['position', ...rest] as const,
  positionComposition: (...rest: [] | [holdingId: string]) =>
    ['position-composition', ...rest] as const,
  positions: () => ['positions'] as const,
  profile: () => ['profile'] as const,
  /** Never fetched: what a half-written profile form is parked under while it is away. */
  profileDraft: () => ['profile-draft'] as const,
  realEstate: () => ['real-estate'] as const,
  relay: () => ['hand-over', 'relay'] as const,
  recommendations: (...rest: [] | [lang: Locale]) => ['recommendations', ...rest] as const,
  scopeAnalysis: (...rest: [] | [path: string]) => ['scopeAnalysis', ...rest] as const,
  sessions: () => ['sessions'] as const,
  // Which file is told apart by a number the screen hands out on each pick, not by its bytes.
  statementPreview: (...rest: [] | [accountId: string, file: number, template: unknown]) =>
    ['statement-preview', ...rest] as const,
  timeline: () => ['timeline'] as const,
  timelineSuggestions: (cursor: { skip: number; floor: number } | null) =>
    ['timeline', 'suggestions', cursor?.skip, cursor?.floor] as const,
  totpStatus: () => ['totp-status'] as const,
  transactions: (
    ...rest:
      | []
      | [filters: TransactionFilters]
      | ['uncategorized']
      | ['rule-suggestion', label: string, pattern: string | null, excludeId: string | null]
  ) => ['transactions', ...rest] as const,
} as const;
