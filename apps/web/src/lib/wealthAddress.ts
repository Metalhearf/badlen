import { ACCOUNT_CATEGORIES } from '@badlen/shared';

/** Apart from `wealthScreen`, so the shell can match an address without loading the screen's arithmetic. */

/**
 * Where this screen's home lives. The segment is French, like every user-visible URL here.
 *
 * Only the home: every page under it sits at the root, `/investissement` and not
 * `/patrimoine/investissement`, each named by a word no other page of the app uses. See
 * `ACCOUNTS_SECTIONS`.
 */
export const ACCOUNTS_PATH = '/patrimoine';

/**
 * The key of the second entry, the one crossing the envelopes: every held line at once.
 * Under the same rule as `ACCOUNTS_HOME_KEY` in `wealthScreen`, so `/lignes` can never be an address a category
 * also answers to.
 */
export const ACCOUNTS_LINES_KEY = 'lignes';

/** The overview of every held line, as an address. */
export const ACCOUNTS_LINES_PATH = `/${ACCOUNTS_LINES_KEY}`;

/**
 * The key of the entry crossing the envelopes the other way: every operation at once.
 * Under the same rule as the two keys above.
 */
export const ACCOUNTS_OPERATIONS_KEY = 'operations';

/** The ledger of every operation, as an address. */
export const ACCOUNTS_OPERATIONS_PATH = `/${ACCOUNTS_OPERATIONS_KEY}`;

/** Every source that keeps an account up to date by itself, under the same rule. */
export const ACCOUNTS_SYNC_KEY = 'synchronisations';
export const ACCOUNTS_SYNC_PATH = `/${ACCOUNTS_SYNC_KEY}`;

/**
 * The first segments of every page of this section other than its home.
 *
 * `App.tsx` declares the same words, one set of routes each, rather than a `:category`
 * segment at the root: a parameter there would take every address the app does not know,
 * `/budgte` included, and hand it to this screen instead of the page that says it does not
 * exist. Derived from `ACCOUNT_CATEGORIES` on both sides, so a category added in the
 * shared package gains its address without either file being edited.
 */
const ACCOUNTS_SECTIONS: readonly string[] = [
  ...ACCOUNT_CATEGORIES,
  ACCOUNTS_OPERATIONS_KEY,
  ACCOUNTS_LINES_KEY,
  ACCOUNTS_SYNC_KEY,
];

/**
 * Whether an address is one of this section's pages, its home included.
 *
 * The sidebar needs it: its Comptes entry is `/patrimoine` and the pages it holds are not
 * under that prefix, so matching the prefix alone would leave the entry unmarked on every
 * page but the home.
 */
export function isAccountsAddress(pathname: string): boolean {
  if (pathname === ACCOUNTS_PATH) return true;
  const first = pathname.split('/')[1] ?? '';
  return ACCOUNTS_SECTIONS.includes(first);
}
