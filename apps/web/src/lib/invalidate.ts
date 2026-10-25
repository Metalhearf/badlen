import type { QueryClient } from '@tanstack/react-query';
import { qk } from './queryKeys';

/**
 * What a write has just changed, named by what it was rather than by the keys it moves.
 *
 * A call site answers "what did the reader just change". A per-screen list answers "what
 * keys do the neighbours list", and two screens making the same edit then expire
 * different answers, which is a figure still on display after the write that changed it.
 *
 * Widening one of these costs little: `invalidateQueries` refetches only the queries
 * mounted right now, and merely marks the rest stale for whenever they are read again.
 */
function expire(qc: QueryClient, keys: readonly (readonly unknown[])[]): void {
  for (const queryKey of keys) void qc.invalidateQueries({ queryKey });
}

/**
 * What something is worth has moved: a line, a property, a loan, an account, a quote.
 *
 * The base every wealth write shares. It reaches the holdings themselves, the accounts
 * that sum them, the categories above those, the curve the wealth screen leads with, and
 * the three answers computed from the same figures by routes of their own, the
 * analytics, one account's performance and the analysis of whatever scope is open. The
 * API takes a fresh point of the curve on every such write, so the curve is on this list
 * for the same reason the accounts are: the figure the server answers has changed.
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
  ]);
}

/**
 * A write about one account: its terms, its identity, a balance stated on it, or what it
 * holds. Its own balance history and the fee ledger on top of the wealth base, because
 * both are answers of the account's own tabs, one click from the form that just wrote.
 */
export function invalidateAccount(qc: QueryClient, accountId: string): void {
  invalidateWealth(qc);
  expire(qc, [qk.balances(accountId), qk.fees()]);
}

/**
 * One line's quantity, cost, fees or quote has moved.
 *
 * The line's own answer and its composition on top of the wealth base: they are what the
 * panel the reader has open is drawn from, and a repair made in it that left them alone
 * put the corrected figure beside the old one on the same screen.
 */
export function invalidateValuation(qc: QueryClient, holdingId: string): void {
  invalidateWealth(qc);
  expire(qc, [qk.position(holdingId), qk.positionComposition(holdingId), qk.fees()]);
}

/**
 * An order was written, corrected or deleted.
 *
 * A lot is a valuation and a row of the operations list at once: a reader correcting an
 * order in the month it happened in is looking at the very row the write just changed.
 */
export function invalidateLots(qc: QueryClient, holdingId: string | null): void {
  // An order left behind by a deleted line has no line of its own to refresh.
  if (holdingId) invalidateValuation(qc, holdingId);
  else invalidateWealth(qc);
  expire(qc, [qk.movements(), qk.fees()]);
}

/**
 * A cash operation was entered, corrected, deleted or filed under another category.
 *
 * The list itself, the same rows read a second way by the month-by-month movements of an
 * account or a category, the category totals, and the three pages that sum operations:
 * the budget, the wealth curve and the insight cards. The cards are on the list because
 * they read the same transactions with a 30-second `staleTime`, which is how long a
 * corrected figure would otherwise go on reading as the old one.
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
