/**
 * What the reader is asking the transaction list for, and how that question reaches the
 * API.
 *
 * Its own module rather than state inside the page for one reason: the same object has to
 * be read three ways. The bar renders it, the query key identifies it, and the route
 * receives it as a query string. Keeping the shape in one place is what stops the third
 * from drifting from the first, which is the classic way a filter ends up drawn on screen
 * and never sent.
 *
 * Everything here is empty-by-default and empty means "do not ask": a blank search is not a
 * search for blankness, and no direction is both directions.
 */
export interface TransactionFilters {
  /** Free text, matched by the API against the bank's label and the reader's note. */
  q: string;
  /** An account id, or '' for every account. */
  accountId: string;
  /**
   * A category id, or ''. Naming a parent also brings back its sub-categories; the bar
   * says so out loud rather than leaving it to be discovered.
   */
  categoryId: string;
  /** The operations nothing files. Never on at the same time as `categoryId`. */
  uncategorized: boolean;
  /** Both ends inclusive, ISO days, either one alone being a half-open window. */
  from: string;
  to: string;
  /** '' for both ways, 'in' for what came in, 'out' for what went out. */
  direction: '' | 'in' | 'out';
}

export const NO_FILTERS: TransactionFilters = {
  q: '',
  accountId: '',
  categoryId: '',
  uncategorized: false,
  from: '',
  to: '',
  direction: '',
};

/** Whether the reader is asking anything at all, which is what tells the two empty lists apart. */
export function hasFilters(f: TransactionFilters): boolean {
  return (
    f.q.trim() !== '' ||
    f.accountId !== '' ||
    f.categoryId !== '' ||
    f.uncategorized ||
    f.from !== '' ||
    f.to !== '' ||
    f.direction !== ''
  );
}

/**
 * The filters as `GET /transactions` reads them, cursor included.
 *
 * Blank values are left out entirely rather than sent empty, so the request a reader who
 * cleared their filters makes is byte for byte the one they made before touching anything.
 *
 * `uncategorized` and `categoryId` cannot both be sent: the route refuses the pair, and
 * the bar already makes them exclusive on screen. The guard is repeated here so no future
 * caller of this function can build the refused request by accident.
 */
export function transactionsQuery(f: TransactionFilters, after?: string): string {
  const params = new URLSearchParams();
  const q = f.q.trim();
  if (q) params.set('q', q);
  if (f.accountId) params.set('accountId', f.accountId);
  if (f.uncategorized) params.set('uncategorized', 'true');
  else if (f.categoryId) params.set('categoryId', f.categoryId);
  if (f.from) params.set('from', f.from);
  if (f.to) params.set('to', f.to);
  if (f.direction) params.set('direction', f.direction);
  if (after) params.set('after', after);
  const query = params.toString();
  return query ? `/transactions?${query}` : '/transactions';
}
