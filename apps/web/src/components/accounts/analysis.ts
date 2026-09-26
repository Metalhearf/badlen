import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';

/**
 * Which of the two levels of the accounts screen is asking.
 *
 * The same two the Performance tab beside it answers for, and deliberately smaller
 * than its scope: this tab needs nothing but the address, because the server has
 * already decided everything the account's type would have been asked about.
 */
export type AnalysisScope =
  { kind: 'category'; categoryKey: string } | { kind: 'account'; accountId: string };

/** What GET /analysis/category/:key and GET /analysis/account/:id answer. */
export interface ScopeAnalysis {
  /** Lines of any kind. Zero is an empty scope, and reads differently from the next. */
  heldLines: number;
  /** Lines an ongoing charge and a sector can be read off: funds, ETFs, shares. */
  investedLines: number;
  investedValue: number;
  /** The part of `investedValue` whose line declares an ongoing charge. */
  ratedValue: number;
  /** Value-weighted ongoing charge, null when no priced line declares one. */
  avgTer: number | null;
  projected: { years: number; ter: number; amount: number };
  costCurve: { year: number; cost: number }[];
  /** Largest first, as shares of `sectorCoverageValue` rather than of the scope. */
  sectors: { key: string; pct: number }[];
  sectorCoverageValue: number;
  /** `sectorCoverageValue` as a percentage of `investedValue`. */
  sectorCoverage: number;
  sectorsAsOf: string | null;
}

/**
 * The analysis of a category or of one account, from the route that answers it.
 *
 * Both are one route apart and answer the same shape, so unlike the performance hook
 * next door this one has nothing to reconcile: the difference between the two levels
 * is a path segment. A stale time of an hour, because the answer moves when a price
 * moves or a reader types a TER, and the sector split behind it is cached for a week
 * on the server: refetching it on every tab change would spend a network round trip
 * to be told the same thing.
 */
export function useScopeAnalysis(scope: AnalysisScope): {
  data: ScopeAnalysis | undefined;
  isLoading: boolean;
} {
  const path =
    scope.kind === 'category'
      ? `/analysis/category/${scope.categoryKey}`
      : `/analysis/account/${scope.accountId}`;
  const { data, isLoading } = useQuery({
    queryKey: qk.scopeAnalysis(path),
    queryFn: () => api.get<ScopeAnalysis>(path),
    staleTime: 60 * 60 * 1000,
  });
  return { data, isLoading };
}
