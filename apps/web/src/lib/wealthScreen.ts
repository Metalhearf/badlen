import {
  ACCOUNT_CATEGORIES,
  accountCategoryOf,
  compareAmounts,
  compareCategories,
  isLiabilityCategory,
  sumAmounts,
} from '@badlen/shared';
import { holdsLines, type AccountRow } from './accounts';
import { categoryLabel } from './assetClasses';

/**
 * Every category, labelled, in the order every surface shows them. What a reader is
 * offered to pick from, as against `splitAccountsByCategory` below, which is what they
 * hold: a filter offers categories the reader has no account in.
 */
export function categoryOptions(): { value: string; label: string }[] {
  return ACCOUNT_CATEGORIES.map((key) => ({ value: key, label: categoryLabel(key) }));
}

/**
 * Account category key + its label in the reader's language. The rule itself is
 * `accountCategoryOf` in the shared package, which the allocation ring on the same screen
 * also reads.
 */
function accountCategory(account: AccountRow): { key: string; label: string } {
  const key = accountCategoryOf(account);
  return { key, label: categoryLabel(key) };
}

/**
 * The tabs this screen can open, in the order the bar draws them.
 *
 * The key is what the panel switches on and never changes; the slug and the label do,
 * because the first tab lists a different thing at each level and is named for what it
 * lists. Performance, Distribution and Analyse are rows of the first tab rather than tabs
 * (see `DetailRows`), drawn as `categoryRows` and `accountRows` below decide.
 */
export type CategoryTabKey = 'assets' | 'transactions' | 'fiscal' | 'settings';

/** One tab, as the bar and the address both need it. */
export interface DetailTab {
  key: CategoryTabKey;
  /** The segment in the address. French on purpose: these are user-visible URL. */
  slug: string;
  /** What the bar reads, under `accounts.tab.`. */
  labelKey: string;
}

/**
 * The first tab, in its three shapes: it is named and addressed for what it lists. A
 * category lists the accounts filed under it, an account holding securities lists its
 * lines, and an account whose whole value is a typed balance lists nothing and is
 * "Détails". "Actif" is none of the three: on this screen an actif is what the reader owns
 * against what they owe, which is what the home view's two headings oppose.
 */
const CONTENTS_ACCOUNTS: DetailTab = { key: 'assets', slug: 'comptes', labelKey: 'accounts' };
const CONTENTS_LINES: DetailTab = { key: 'assets', slug: 'lignes', labelKey: 'lines' };
const CONTENTS_DETAILS: DetailTab = { key: 'assets', slug: 'details', labelKey: 'details' };
/* A fourth shape of that same first tab, for the one category whose body is not a table of
   accounts: a property is an account filed under `immobilier`, but what the screen draws is
   a card of walls. */
const CONTENTS_PROPERTIES: DetailTab = { key: 'assets', slug: 'biens', labelKey: 'properties' };

/**
 * What one of these lists holds, in the one word the product uses for that thing.
 *
 * The table drawing the list is the same component at all three places, so only the caller
 * knows whether it counted comptes, dettes or lignes; the word travels with the list, from
 * here. Two shapes and not three, because `CONTENTS_DETAILS` lists nothing.
 */
export interface ListedThing {
  /** `{{count}} compte` or `{{count}} ligne`, beside the word Total. */
  countKey: string;
  /** What a search that matches nothing says it matched none of. */
  noMatchKey: string;
}

/** A category's own tab, and the only list here whose rows are accounts. */
export const LISTS_ACCOUNTS: ListedThing = {
  countKey: 'accounts.accountCount',
  noMatchKey: 'accounts.assets.noMatchAccounts',
};

/** An account's own tab, and the overview crossing every envelope: both list lines. */
export const LISTS_LINES: ListedThing = {
  countKey: 'accounts.lineCount',
  noMatchKey: 'accounts.assets.noMatchLines',
};

/**
 * The one that asks the same question of whatever is opened, so it keeps one name.
 *
 * "Mouvements" and not "Transactions": a movement is the genus and the tab lists three
 * species of it, a cash operation, a dated order on a line, and a variation between two
 * stated balances. "Opération" is one of the three and is what the ledger at /operations
 * reads. The key it switches on stays `transactions`, which nobody sees.
 */
const TRANSACTIONS: DetailTab = {
  key: 'transactions',
  slug: 'mouvements',
  labelKey: 'movements',
};

/**
 * What can be set on the envelope itself, as opposed to what it holds and what has moved
 * through it.
 */
const SETTINGS: DetailTab = { key: 'settings', slug: 'reglages', labelKey: 'settings' };

/**
 * What selling this account's lines would cost in tax, and what waiting out its own
 * threshold would save. Drawn only where it has something to say: an account whose lines
 * are all at a loss, or priced by nobody, has no latent tax to estimate and therefore no
 * tab (see `hasFiscalEstimate`).
 */
const FISCAL: DetailTab = { key: 'fiscal', slug: 'fiscalite', labelKey: 'fiscal' };

/**
 * What a perimeter holds, as the two questions the rows of the first tab depend on. Read
 * off the accounts rather than off the category's name, so a category that gains its first
 * PEA gains its Analyse row on the same render.
 */
export interface RowsShown {
  /**
   * The ring dividing this whole into its parts, and it needs at least one part to
   * divide: the accounts of a category, the lines of a compte.
   */
  distribution: boolean;
  /**
   * The ongoing charge and the sector split, read off held securities and off nothing
   * else: a category of comptes courants has neither, whatever is paid into it.
   */
  analysis: boolean;
}

/**
 * The rows the first tab of a perimeter draws, beside the one it always draws.
 *
 * Performance is not in here: every perimeter has a value and a history of it, so that
 * block always has something true to say. Where the flows are not dated it withholds the
 * percentage and says why (see `PerformanceRow`).
 */
export function categoryRows(accounts: AccountRow[]): RowsShown {
  return {
    distribution: accounts.length > 0,
    analysis: accounts.some((it) => holdsLines(it.type)),
  };
}

/** The same, for one account: it divides into the lines it holds, if it holds any. */
export function accountRows(account: AccountRow): RowsShown {
  const lines = holdsLines(account.type);
  return { distribution: lines, analysis: lines };
}

/**
 * The two tabs every perimeter opens on: what it lists and what has moved through it.
 *
 * `categoryTabs` and `accountTabs` stay separate because the first tab is named for what
 * it lists, and that is a different list at each level.
 */
function detailTabs(contents: DetailTab): DetailTab[] {
  return [contents, TRANSACTIONS];
}

/**
 * The tabs one category opens on: what it holds, then what has moved through it. The key
 * decides the first tab's name, and only real estate answers anything but "Comptes".
 */
export function categoryTabs(categoryKey?: string): DetailTab[] {
  return detailTabs(categoryKey === 'immobilier' ? CONTENTS_PROPERTIES : CONTENTS_ACCOUNTS);
}

/** The tabs one account opens on, its first named for the shape of this account. */
export function accountTabs(
  account: AccountRow,
  /** Whether this account has a latent tax to estimate; decided by the caller, which is
      the one place that holds the lines (see `AccountDetail`). */
  shows: { taxable?: boolean } = {},
): DetailTab[] {
  const own = detailTabs(holdsLines(account.type) ? CONTENTS_LINES : CONTENTS_DETAILS);
  return [...own, ...(shows.taxable ? [FISCAL] : []), SETTINGS];
}

/**
 * Where this screen's home lives. The segment is French, like every user-visible URL here.
 *
 * Only the home: every page under it sits at the root, `/investissement` and not
 * `/patrimoine/investissement`, each named by a word no other page of the app uses. See
 * `ACCOUNTS_SECTIONS`.
 */
export const ACCOUNTS_PATH = '/patrimoine';

/**
 * Whether a category tab is the one its category's own address already opens on.
 *
 * `categoryTabs` leads with `CONTENTS_ACCOUNTS`, or `CONTENTS_PROPERTIES` for real
 * estate, so this is either of them. `categoryTabPath` below leaves the segment off,
 * `Accounts` redirects the long form onto the short one, and the tab bar has to match this
 * tab with `end`: its address is a prefix of every sibling's.
 */
export function isDefaultCategoryTab(tabSlug: string): boolean {
  return tabSlug === CONTENTS_ACCOUNTS.slug || tabSlug === CONTENTS_PROPERTIES.slug;
}

/**
 * One tab of one category, as an address. The routes in `App.tsx` mirror this shape.
 *
 * The first tab writes no segment, so one address names that screen; the long form is
 * still valid and `Accounts` rewrites it onto this one.
 */
export function categoryTabPath(categoryKey: string, tabSlug: string): string {
  const category = `/${categoryKey}`;
  return isDefaultCategoryTab(tabSlug) ? category : `${category}/${tabSlug}`;
}

/**
 * The segment that tells one account's view apart from a tab of its category.
 *
 * Without it `/investissement/<id>` would be an account id sitting exactly where a tab
 * slug sits, and the screen would have to guess which of the two it was handed.
 */
const ACCOUNT_SEGMENT = 'compte';

/** One tab of one account, as an address, under the category it is filed in. */
export function accountTabPath(categoryKey: string, accountId: string, tabSlug: string): string {
  return `/${categoryKey}/${ACCOUNT_SEGMENT}/${accountId}/${tabSlug}`;
}

/**
 * One account, as an address, on whatever its first tab happens to be. What a link from
 * elsewhere takes: the first tab is named for the shape of the account (`accountTabs`), so
 * a caller that does not hold the account cannot name its slug.
 */
export function accountPath(categoryKey: string, accountId: string): string {
  return `/${categoryKey}/${ACCOUNT_SEGMENT}/${accountId}`;
}

/** The accounts of one category, and what the category is worth. */
export interface AccountCategoryGroup {
  key: string;
  label: string;
  /**
   * Every account filed under the category, archived ones included. What a reader sees
   * listed is this same array, so the total above the list counts exactly the rows under
   * it.
   */
  accounts: AccountRow[];
  /** To the cent, as a decimal string: these amounts never pass through a float. */
  total: string;
}

/** The categories, told apart by what they are, plus the denominator of every share. */
export interface CategorySplit {
  /** Categories of things the reader owns, largest first. */
  assets: AccountCategoryGroup[];
  /** Categories of debts, largest debt first. A debt is not an asset. */
  liabilities: AccountCategoryGroup[];
  /** What the asset categories add up to: what a share on this screen is a share of. */
  assetTotal: string;
}

/**
 * The key the section's home answers to, and the one thing it must not collide with:
 * every other destination is keyed on a category, so this is a word `ACCOUNT_CATEGORIES`
 * does not hold. It is also what `aria-labelledby` names on the home view.
 */
export const ACCOUNTS_HOME_KEY = 'apercu';

/**
 * The key of the second entry, the one crossing the envelopes: every held line at once.
 * Under the same rule as the home key, so `/lignes` can never be an address a category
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
];

/**
 * Whether an address is one of this section's pages, its home included.
 *
 * The sidebar needs it: its Patrimoine entry is `/patrimoine` and the pages it holds are
 * not under that prefix, so matching the prefix alone would leave the section unmarked and
 * its categories folded on every page but the home.
 */
export function isAccountsAddress(pathname: string): boolean {
  if (pathname === ACCOUNTS_PATH) return true;
  const first = pathname.split('/')[1] ?? '';
  return ACCOUNTS_SECTIONS.includes(first);
}

/** Whether this reader holds a line at all, which is what the Lignes tab depends on. */
export function holdsAnyLine(accounts: AccountRow[]): boolean {
  return accounts.some((it) => holdsLines(it.type));
}

/**
 * Accounts grouped the way the product already groups them, then told apart by whether the
 * category holds things owned or debts.
 *
 * The grouping is `accountCategory`, which reads `accountCategoryOf` from the shared
 * package, so what a category holds here and what the API files under it cannot part
 * company. Debts are grouped like everything else and then set aside rather than dropped,
 * and never added into a total of assets; `isLiabilityCategory` is the one list of them.
 *
 * Ordered by `compareCategories`, the one order the shared package holds: commonest
 * holding first, so the categories sit where they sit everywhere else in the app and do
 * not move when a figure does. The accounts inside a category are the heaviest first,
 * which is a table rather than a navigation.
 */
export function splitAccountsByCategory(accounts: AccountRow[]): CategorySplit {
  const byCategory = new Map<string, AccountRow[]>();
  for (const account of accounts) {
    const { key } = accountCategory(account);
    const rows = byCategory.get(key);
    if (rows) rows.push(account);
    else byCategory.set(key, [account]);
  }

  const groups = [...byCategory.entries()].map<AccountCategoryGroup>(([key, rows]) => ({
    key,
    label: accountCategory(rows[0]!).label,
    accounts: [...rows].sort((x, y) => compareAmounts(y.valueEur, x.valueEur)),
    total: sumAmounts(rows.map((a) => a.valueEur)),
  }));

  const assets = groups
    .filter((g) => !isLiabilityCategory(g.key))
    .sort((x, y) => compareCategories(x.key, y.key));
  const liabilities = groups
    .filter((g) => isLiabilityCategory(g.key))
    .sort((x, y) => compareCategories(x.key, y.key));

  return { assets, liabilities, assetTotal: sumAmounts(assets.map((g) => g.total)) };
}
