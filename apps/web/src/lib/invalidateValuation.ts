import type { QueryClient } from '@tanstack/react-query';

/**
 * Everything a write that revalues one line moves.
 *
 * A quantity, a cost or a quote decides what a line is worth, so it reaches the positions
 * page, the accounts, the dashboard curve and the pill beside it, and the tabs of the
 * account one click away, which answer from routes of their own. The API takes a fresh
 * point of the curve on every such write, so `dashboard` is on this list for the same
 * reason `accounts` is: the figure it answers has just changed on the server.
 *
 * `invalidateLots` adds what only an order moves on top of this.
 */
export function invalidateValuation(qc: QueryClient, holdingId: string): void {
  for (const key of [
    ['positions'],
    ['position', holdingId],
    ['accounts'],
    ['dashboard'],
    ['analytics'],
    ['accountPerformance'],
    ['scopeAnalysis'],
  ]) {
    void qc.invalidateQueries({ queryKey: key });
  }
}
