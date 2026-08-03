import { TRANSACTION_SEARCH_MAX_LENGTH } from '@badlen/shared';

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

/**
 * A window whose end precedes its start, which is a question with no answer rather than a
 * question with no result.
 *
 * The route refuses it, and it is reachable two ways: typing the second date before
 * correcting the first, and an address hand-edited or kept from a mistyped one. Named here
 * so the bar can say so and the page can decline to ask.
 */
export function periodReversed(f: TransactionFilters): boolean {
  return f.from !== '' && f.to !== '' && f.from > f.to;
}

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

/**
 * The names the filters carry in the address bar.
 *
 * French, like every other user-visible slug in this app: the address is read by the person
 * who owns the account, and `/transactions?recherche=plombier&sens=sorties` is a sentence
 * they can check, edit and send to themselves. The wire names stay English on the API side
 * and are translated by `transactionsQuery`; the two vocabularies are deliberately not the
 * same one.
 */
const PARAM = {
  q: 'recherche',
  account: 'compte',
  category: 'categorie',
  uncategorized: 'sans-categorie',
  from: 'du',
  to: 'au',
  direction: 'sens',
} as const;

/** How the two directions are spelled in the address, and nowhere else. */
const DIRECTION_SLUG = { in: 'entrees', out: 'sorties' } as const;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A day that exists, and not merely a string shaped like one.
 *
 * The shape alone accepts `2026-13-45` and `2026-02-31`, which the route would take, hand
 * to `new Date`, and turn into a window nobody asked for: the second rolls forward to the
 * third of March. Round-tripping through `Date` is what tells the two apart.
 */
function isDay(value: string): boolean {
  if (!ISO_DAY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * The filters an address describes.
 *
 * Total rather than partial: an address is typed, truncated, pasted and kept in bookmarks,
 * so every value that is not one this app writes is read as absent. What that buys is the
 * one guarantee this codec owes its caller — the object it returns can always be sent. A
 * search longer than the column allows is cut to it, a day that is not a day is dropped,
 * and `sans-categorie` beats a category named beside it rather than the two travelling
 * together into the pair the route refuses.
 */
export function filtersFromParams(params: URLSearchParams): TransactionFilters {
  const day = (name: string) => {
    const value = params.get(name) ?? '';
    return isDay(value) ? value : '';
  };
  const raw = params.get(PARAM.direction);
  const uncategorized = params.get(PARAM.uncategorized) === '1';
  return {
    q: (params.get(PARAM.q) ?? '').slice(0, TRANSACTION_SEARCH_MAX_LENGTH),
    accountId: params.get(PARAM.account) ?? '',
    categoryId: uncategorized ? '' : (params.get(PARAM.category) ?? ''),
    uncategorized,
    from: day(PARAM.from),
    to: day(PARAM.to),
    direction: raw === DIRECTION_SLUG.in ? 'in' : raw === DIRECTION_SLUG.out ? 'out' : '',
  };
}

/**
 * The same filters written back into an address, on top of whatever else it carries.
 *
 * The seven names are cleared before the active ones are written, so a filter taken off
 * leaves the address rather than lingering in it, and an address with no filter left is the
 * bare route again. Everything the page did not put there is left alone.
 */
export function filtersToParams(f: TransactionFilters, existing: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams(existing);
  for (const name of Object.values(PARAM)) params.delete(name);
  const q = f.q.trim();
  if (q) params.set(PARAM.q, q);
  if (f.accountId) params.set(PARAM.account, f.accountId);
  if (f.uncategorized) params.set(PARAM.uncategorized, '1');
  else if (f.categoryId) params.set(PARAM.category, f.categoryId);
  if (f.from) params.set(PARAM.from, f.from);
  if (f.to) params.set(PARAM.to, f.to);
  if (f.direction) params.set(PARAM.direction, DIRECTION_SLUG[f.direction]);
  return params;
}
