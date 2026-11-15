import {
  TRANSACTION_SEARCH_MAX_LENGTH,
  type SortOrder,
  type TransactionSort,
} from '@badlen/shared';

/**
 * What the reader is asking the transaction list for: rendered by the bar, used as the
 * query key, and sent as a query string, from one shape. Empty means "do not ask".
 */
export interface TransactionFilters {
  /** Free text, matched by the API against the bank's label and the reader's note. */
  q: string;
  /** An account id, or '' for every account. */
  accountId: string;
  /** A category id, or ''; a parent brings its sub-categories, and the bar says so. */
  categoryId: string;
  /** The operations nothing files. Never on at the same time as `categoryId`. */
  uncategorized: boolean;
  /** Both ends inclusive, ISO days, either one alone being a half-open window. */
  from: string;
  to: string;
  /** '' for both ways, 'in' for what came in, 'out' for what went out. */
  direction: '' | 'in' | 'out';
  /**
   * Slices of the dashboard's spending ring, comma-separated top-level category ids with
   * `none` for the uncategorized one: what the ring summed into them, and nothing else.
   */
  spending: string;
  /** Not a filter: the order the answer comes in, newest first by default. */
  sort: TransactionSort;
  order: SortOrder;
}

export const NO_FILTERS: TransactionFilters = {
  q: '',
  accountId: '',
  categoryId: '',
  uncategorized: false,
  from: '',
  to: '',
  direction: '',
  spending: '',
  sort: 'date',
  order: 'desc',
};

/**
 * A window whose end precedes its start: a question with no answer, refused by the route,
 * so the bar says so and the page does not ask. Also used by the period selector.
 */
export function periodReversed(f: { from: string; to: string }): boolean {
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
    f.direction !== '' ||
    f.spending !== ''
  );
}

/**
 * The filters as `GET /transactions` reads them, cursor included, blanks left out. Never
 * both `uncategorized` and `categoryId`, which the route refuses.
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
  if (f.spending) params.set('spending', f.spending);
  if (f.sort !== 'date') params.set('sort', f.sort);
  if (f.order !== 'desc') params.set('order', f.order);
  if (after) params.set('after', after);
  const query = params.toString();
  return query ? `/transactions?${query}` : '/transactions';
}

/**
 * The names the filters carry in the address bar: French, like every user-visible slug
 * (`?recherche=plombier&sens=sorties`); the API's wire names stay English.
 */
const PARAM = {
  q: 'recherche',
  account: 'compte',
  category: 'categorie',
  uncategorized: 'sans-categorie',
  from: 'du',
  to: 'au',
  direction: 'sens',
  spending: 'depenses',
  sort: 'tri',
  order: 'ordre',
} as const;

/** How the two directions are spelled in the address, and nowhere else. */
const DIRECTION_SLUG = { in: 'entrees', out: 'sorties' } as const;
const SORT_SLUG = { date: 'date', amount: 'montant' } as const;
const ORDER_SLUG = { asc: 'croissant', desc: 'decroissant' } as const;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A day that exists: `2026-02-31` has the shape and rolls to 3 March. */
export function isDay(value: string): boolean {
  if (!ISO_DAY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * The filters an address describes, total rather than partial: anything this app does not
 * write reads as absent, so the result can always be sent. A long search is cut, a
 * non-day dropped, and `sans-categorie` beats a category beside it.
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
    spending: params.get(PARAM.spending) ?? '',
    sort: params.get(PARAM.sort) === SORT_SLUG.amount ? 'amount' : 'date',
    order: params.get(PARAM.order) === ORDER_SLUG.asc ? 'asc' : 'desc',
  };
}

/**
 * The same filters written back into an address: the names cleared first, so a
 * removed filter leaves; everything else untouched.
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
  if (f.spending) params.set(PARAM.spending, f.spending);
  if (f.sort !== 'date') params.set(PARAM.sort, SORT_SLUG[f.sort]);
  if (f.order !== 'desc') params.set(PARAM.order, ORDER_SLUG[f.order]);
  return params;
}
