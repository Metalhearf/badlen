import type { QueryClient } from '@tanstack/react-query';
import { qk } from './queryKeys';

/**
 * What a write has just changed, named by what it was rather than by the keys it moves,
 * so two screens making the same edit expire the same answers. Widening is cheap:
 * unmounted queries are only marked stale.
 */
function expire(qc: QueryClient, keys: readonly (readonly unknown[])[]): void {
  for (const queryKey of keys) void qc.invalidateQueries({ queryKey });
}

/**
 * What something is worth has moved: the base every wealth write shares, holdings to
 * curve to the analytics, an account's performance and the open scope's analysis. The API
 * takes a fresh point of the curve on every such write.
 */
export function invalidateWealth(qc: QueryClient): void {
  expire(qc, [
    qk.accounts(),
    qk.positions(),
    qk.realEstate(),
    qk.dashboard(),
    qk.analytics(),
    qk.insights(),
    qk.accountPerformance(),
    qk.accountVariations(),
    qk.scopeAnalysis(),
    qk.timeline(),
  ]);
}

/** A write about one account; its balance history and the fee ledger too. */
export function invalidateAccount(qc: QueryClient, accountId: string): void {
  invalidateWealth(qc);
  expire(qc, [qk.balances(accountId), qk.fees()]);
}

/**
 * One line's quantity, cost, fees or quote has moved: the open panel's own answers too,
 * or it shows the corrected figure beside the old one.
 */
export function invalidateValuation(qc: QueryClient, holdingId: string): void {
  invalidateWealth(qc);
  expire(qc, [qk.position(holdingId), qk.positionComposition(holdingId), qk.fees()]);
}

/** An order was written, corrected or deleted: a valuation and an operations row at once. */
export function invalidateLots(qc: QueryClient, holdingId: string | null): void {
  // An order left behind by a deleted line has no line of its own to refresh.
  if (holdingId) invalidateValuation(qc, holdingId);
  else invalidateWealth(qc);
  expire(qc, [qk.movements(), qk.fees()]);
}

/**
 * A cash operation was entered, corrected, deleted or refiled: the list, the movements,
 * the category totals, the budget, the curve, and the insight cards, whose 30-second
 * `staleTime` would otherwise keep the old figure.
 */
export function invalidateOperation(qc: QueryClient): void {
  expire(qc, [
    qk.transactions(),
    qk.movements(),
    qk.categories(),
    qk.budget(),
    qk.dashboard(),
    qk.insights(),
  ]);
}
