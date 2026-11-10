import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { categoryRecordsDatedFlows, type TimeWindow } from '@badlen/shared';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { failureOf, type LoadFailure } from '../LoadError';
import { useDashboardData, type StackAccount, type WindowChange } from '../NetWorthOverviewCard';
import { periodKey, periodQuery, type Period } from '../../lib/period';
import type { SeriesAssumption, SeriesGap } from '../../lib/provenance';

/** Which of the two levels of the accounts screen is asking. */
export type PerformanceScope =
  | { kind: 'category'; categoryKey: string }
  | { kind: 'account'; accountId: string; accountType: string };

/** One account's move over a window, as the variations route answers for it. */
export interface AccountVariation {
  accountId: string;
  /** False withholds the ratio, exactly as it does on the tab: see `ScopePerformance`. */
  flowsKnown: boolean;
  change: WindowChange | null;
}

/**
 * Every account's variation over one window, for a table that draws one figure per row: a
 * separate route, asking the same question of every account at once, so a list of thirty
 * rows costs one request rather than thirty. Both rest on the same service and the same
 * rule, which is what lets a row and the tab it opens agree.
 */
export function useAccountVariations(win: TimeWindow) {
  return useQuery({
    queryKey: qk.accountVariations(win),
    queryFn: () =>
      api.get<{ window: TimeWindow; accounts: AccountVariation[] }>(
        `/accounts/variations?window=${win}`,
      ),
  });
}

/** What GET /accounts/:id/performance answers. */
interface AccountPerformanceData {
  flowsKnown: boolean;
  series: { date: string; value: string; incomplete: boolean }[];
  change: WindowChange | null;
  seriesGap: SeriesGap | null;
  seriesAssumption: SeriesAssumption | null;
}

/**
 * One scope's performance over a window, in the one shape the tab draws.
 *
 * Both levels answer the same question and both are drawn by the same component, so
 * the difference between them has to end here rather than in the drawing.
 */
export interface ScopePerformance {
  /**
   * The value curve over the window, oldest first.
   *
   * `byAccount` is that day taken apart into the accounts the perimeter holds, and only a
   * category has one: an account divides into the lines it holds, which is a finer grain
   * and another question. Absent when there is nothing to take apart.
   */
  series: {
    date: string;
    value: number;
    incomplete: boolean;
    byAccount?: Record<string, number>;
  }[];
  /** Modified Dietz over the window. Null when the scope has no history to measure. */
  change: WindowChange | null;
  /**
   * Whether this scope's deposits and withdrawals are on file with dates, and so
   * whether the ratio in `change` is a return or merely the difference between two
   * values divided by the first. The tab shows the percentage only when it is the
   * former, and says why when it is not.
   */
  flowsKnown: boolean;
  seriesGap: SeriesGap | null;
  seriesAssumption: SeriesAssumption | null;
  /**
   * The bands the curve can be read as, or null when it cannot be read that way: fewer
   * than two accounts under the category, or fewer than two that ever carry anything over
   * the drawn days. Null is what tells the tab not to offer a decomposition that
   * decomposes nothing, the same rule the wealth card applies to its categories.
   */
  stackAccounts: StackAccount[] | null;
  /** By how much those bands fail to add up to this curve, when they do. */
  stackMismatch: { points: number; of: number; worstEur: string } | null;
}

/**
 * The performance of a category or of one account, from whichever route answers it.
 *
 * A category has a stored history: `GET /dashboard?category=…` reads the per-category
 * breakdown of every stored net-worth point, which is the same curve the top of the
 * screen draws for the whole wealth, so a reader stepping down into a category meets
 * the same numbers they were just looking at. An account has no stored history of its
 * own, a point breaking a day down by category and by nothing finer, so
 * `GET /accounts/:id/performance` values it, by the rule that history is written with.
 *
 * One exception, and the route decides it rather than this hook: a stored point files an
 * account by its type alone, so it cannot answer for a category that tells two kinds of
 * one type apart: Pierre-papier, and the Immobilier those shares were carved out of, on
 * a reader who holds such a share. Those days are valued from the dated balances by the
 * same rule, which is what keeps the two ends of that page agreeing. Nothing here reads
 * differently for it; see `storedHistoryFits` in the shared package.
 *
 * Both hooks are declared on every render and one of them is left idle, because a hook
 * cannot be called conditionally. The idle one costs no request.
 */
export function useScopePerformance(
  scope: PerformanceScope,
  period: Period,
): { data: ScopePerformance | undefined; isLoading: boolean; failure: LoadFailure | null } {
  const isCategory = scope.kind === 'category';
  // The per-account decomposition is asked for with the curve, in the one request, and
  // only by this level: it costs four table reads and a valuation walk the curve itself
  // does not need, and an account has no accounts to divide into.
  const category = useDashboardData(
    period,
    isCategory ? scope.categoryKey : 'all',
    isCategory,
    isCategory,
  );
  const account = useQuery({
    queryKey: qk.accountPerformance(
      scope.kind === 'account' ? scope.accountId : '',
      periodKey(period),
    ),
    queryFn: () =>
      api.get<AccountPerformanceData>(
        `/accounts/${scope.kind === 'account' ? scope.accountId : ''}/performance?${periodQuery(period)}`,
      ),
    enabled: !isCategory,
    // Without it, `data` drops to undefined on every chip the reader presses and the
    // whole block unmounts and remounts under their cursor.
    placeholderData: keepPreviousData,
  });

  if (isCategory) {
    const d = category.data;
    return {
      isLoading: category.isLoading,
      failure: failureOf(category),
      data: d && {
        // The net curve, which for a category is also its gross one: a category holds
        // either things owned or debts, never both, and the two stored columns are the
        // same figure there. `passif` is drawn as the negative value it is.
        series: d.series.map((s) => ({
          date: s.date,
          value: Number(s.net),
          incomplete: s.incomplete,
          byAccount: s.byAccount && numbersOf(s.byAccount),
        })),
        change: d.change,
        flowsKnown: categoryRecordsDatedFlows(scope.categoryKey),
        seriesGap: d.seriesGap,
        seriesAssumption: d.seriesAssumption,
        stackAccounts: d.stackAccounts,
        stackMismatch: d.stackMismatch,
      },
    };
  }

  const d = account.data;
  return {
    isLoading: account.isLoading,
    failure: failureOf(account),
    data: d && {
      series: d.series.map((s) => ({
        date: s.date,
        value: Number(s.value),
        incomplete: s.incomplete,
      })),
      change: d.change,
      // The server has already answered this off the account's type; asking the shared
      // rule again here would be a second place for the answer to be wrong in.
      flowsKnown: d.flowsKnown,
      seriesGap: d.seriesGap,
      seriesAssumption: d.seriesAssumption,
      // An account divides into the lines it holds, and that is a finer grain than this
      // screen offers at either level: the tab draws its curve as a curve.
      stackAccounts: null,
      stackMismatch: null,
    },
  };
}

/** The API's decimal strings as the numbers a chart plots. */
function numbersOf(row: Record<string, string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(row)) out[key] = Number(value);
  return out;
}
