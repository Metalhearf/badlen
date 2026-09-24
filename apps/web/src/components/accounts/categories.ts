import {
  ACCOUNT_CATEGORIES,
  accountCategoryOf,
  compareAmounts,
  compareCategories,
  isLiabilityCategory,
  sumAmounts,
} from '@badlen/shared';
import { holdsLines, type AccountRow } from '../../lib/accounts';
import { categoryLabel } from '../../lib/assetClasses';

/**
 * Every category, labelled, in the order every surface shows them.
 *
 * What a reader is offered to pick from, as against `splitAccountsByCategory` below,
 * which is what a reader holds: a filter has to offer the category the reader has no
 * account in, or unticking it is the only way to discover it was never there. The list
 * is the derived one and the order is the shared one, so neither is a copy -- the
 * dashboard filter used to carry six of the ten, written out by hand, and a reader
 * holding a property, a SCPI, an object or a loan had no box for it.
 */
export function categoryOptions(): { value: string; label: string }[] {
  return ACCOUNT_CATEGORIES.map((key) => ({ value: key, label: categoryLabel(key) }));
}

/**
 * Account category key + its label in the reader's language.
 *
 * The rule itself is `accountCategoryOf` in the shared package, beside the table it
 * refines: the allocation ring on the dashboard groups the same accounts and sits on the
 * same screen as the list this feeds, so the two cannot each keep their own answer.
 */
function accountCategory(account: AccountRow): { key: string; label: string } {
  const key = accountCategoryOf(account);
  return { key, label: categoryLabel(key) };
}

/**
 * The two questions this screen can be asked, in the order the bar draws them.
 *
 * The key is what the panel switches on and never changes; the slug and the label do,
 * because the first tab lists a different thing at each level and is named for what it
 * lists.
 *
 * It was five until 2026-08-19, and the three that went were not deleted: Performance,
 * Distribution and Analyse are now rows of the first tab, stacked in that order above
 * and below what it lists (see `DetailRows`). A reader opening a category had to visit
 * four addresses to learn what the one screen now says at a glance, and three of those
 * four were one block of content each -- a tab bar is for questions that do not fit
 * together, and those three fit. Which rows are drawn at all is `categoryRows` and
 * `accountRows` below, on the same rule that used to decide which tabs were: a block
 * over nothing is worse than no block.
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
 * The first tab, in its three shapes: it is named and addressed for what it lists.
 *
 * A category lists the accounts filed under it, so it is "Comptes"; an account holding
 * securities lists the lines it holds, so it is "Lignes"; and an account whose whole
 * value is a balance somebody typed lists nothing at all, so it is "Détails" -- the
 * place its own facts belong, with its lines added, corrected and removed on
 * Mouvements. Calling all three "Actifs" made a category of livrets promise a list of
 * assets and hand back a list of comptes.
 *
 * "Actif" is not one of the three, and that is the second half of the same decision:
 * on this screen an actif is what the reader owns as against what they owe, which is
 * what the two headings of the home view already oppose ("Une dette n'est pas un
 * actif"). A tab named for it over a list of held lines made the word mean two things
 * one click apart, and the total under it then counted debts as assets. "Ligne" is the
 * word the rest of this section already uses for a held security -- "Vos lignes",
 * "Ajouter une ligne", "Répartition par ligne" -- so nothing here is invented.
 *
 * The name still describes the middle row alone, which is the list, and that is the
 * right thing for it to describe: the rows above and below it carry their own headings,
 * and a tab named for the sum of three blocks would be named "Comptes, sa performance,
 * sa répartition et son analyse" or else named nothing at all.
 */
const CONTENTS_ACCOUNTS: DetailTab = { key: 'assets', slug: 'comptes', labelKey: 'accounts' };
const CONTENTS_LINES: DetailTab = { key: 'assets', slug: 'lignes', labelKey: 'lines' };
const CONTENTS_DETAILS: DetailTab = { key: 'assets', slug: 'details', labelKey: 'details' };
/* A fourth shape of that same first tab, for the one category whose body is not a table
   of accounts. Every property IS an account filed under `immobilier`, but what the screen
   draws is a card of walls -- surface, address, loan -- and calling that tab "Comptes"
   named the storage rather than the thing. Same rule as the three above: the tab is named
   for what it lists. */
const CONTENTS_PROPERTIES: DetailTab = { key: 'assets', slug: 'biens', labelKey: 'properties' };

/**
 * What one of these lists holds, in the one word the product uses for that thing.
 *
 * The table drawing the list is the same component at all three places, and it used to
 * name what it counted itself: "3 actifs" under a category of three comptes, "2 actifs"
 * under two dettes, "5 actifs" on the rail entry called Vos lignes. A total that counts
 * something has to say what, and only its caller knows -- so the word travels with the
 * list, from here, beside the tab names that are made the same way and for the same
 * reason.
 *
 * Two shapes and not three, because `CONTENTS_DETAILS` lists nothing: an account whose
 * value is a typed balance has its own facts on that tab and no table at all.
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
 * "Mouvements" and not "Transactions", because a movement is the genus and the tab
 * lists three species of it: a cash operation, a dated order on a line, and a variation
 * between two stated balances. The body of the tab has always said so -- "Aucun
 * mouvement sur ce périmètre", "{{shown}} mouvements affichés" -- and only its own name
 * said otherwise. "Opération" is one of the three and stays that: it is what the rail's
 * ledger at /operations reads, and it reads nothing else.
 *
 * The slug is `mouvements`, the word the tab reads: an address that says one thing while
 * the screen it opens says another is a small lie the reader has no way to check. The key
 * it switches on stays `transactions`, which is a shape of the route and not a word
 * anybody sees.
 */
const TRANSACTIONS: DetailTab = {
  key: 'transactions',
  slug: 'mouvements',
  labelKey: 'movements',
};

/**
 * What can be set on the envelope itself, as opposed to what it holds and what has moved
 * through it. It gathers cards that were buried in the middle of the first tab and two
 * fields that lived on /frais, one screen away from the account they are a fact about.
 */
const SETTINGS: DetailTab = { key: 'settings', slug: 'reglages', labelKey: 'settings' };

/**
 * What selling this account's lines would cost in tax, and what waiting out its own
 * threshold would save.
 *
 * A tab of its own, because it answers a different question from the three beside it: it
 * is the one thing on this screen that is not a fact about today. It sat under the table
 * of lines, and it was tried for a day as a second view of the performance card, where it
 * read as a reading of the curve rather than as a question of its own.
 *
 * Drawn only where it has something to say, which is the rule this file already holds for
 * the rows of the first tab: a block over nothing promises an answer and hands back an
 * apology. An account whose lines are all at a loss, or priced by nobody, has no latent
 * tax to estimate and therefore no tab -- see `hasFiscalEstimate`.
 */
const FISCAL: DetailTab = { key: 'fiscal', slug: 'fiscalite', labelKey: 'fiscal' };

/**
 * What a perimeter holds, as the two questions the rows of the first tab depend on.
 *
 * Read off the accounts rather than off the category's name, which is the point: a
 * category that gains its first PEA gains its Analyse row on the same render, and a
 * type of account nobody has thought of yet gets the right screen without this file
 * being edited.
 */
export interface RowsShown {
  /**
   * The ring dividing this whole into its parts, and it needs at least one part to
   * divide: the accounts of a category, the lines of a compte.
   */
  distribution: boolean;
  /**
   * The ongoing charge and the sector split, which are read off held securities and
   * off nothing else. A category of comptes courants has neither, whatever is paid
   * into it.
   */
  analysis: boolean;
}

/**
 * The rows the first tab of a perimeter draws, beside the one it always draws.
 *
 * The rule is the one this file has held since the tabs were five, moved down a level
 * with them: a block drawn over nothing is worse than one that is not there, because it
 * promises an answer and hands back an apology, and the reader has no way of telling
 * that from a screen that failed to load. What changes is only what disappearing costs:
 * a missing tab left a gap in a bar, a missing row leaves the rows under it to move up,
 * which is why a compte courant comes out as its own facts and its own curve and
 * nothing else -- and that is the right screen for a compte courant.
 *
 * Performance is not in here, and its absence is a decision rather than an oversight:
 * every perimeter has a value and a history of that value, so the block always has
 * something true to say. Where the flows are not dated it withholds the percentage and
 * says why, which is an answer and not an apology (see `PerformanceTab`).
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
 * The tabs a perimeter opens on. Two, at both levels and whatever it holds.
 *
 * They are not deduced from anything any more, and that is what folding three of the
 * five into the first one bought: what it lists and what has moved through it are two
 * questions every perimeter answers. `categoryTabs` and `accountTabs` stay separate
 * because the first tab is named for what it lists, and that is a different list at
 * each level.
 */
function detailTabs(contents: DetailTab): DetailTab[] {
  /* The study proposed renaming this tab "Opérations". It is "Mouvements" since the
     vocabulary pass of 2026-09-05 settled one word per object, and that decision is the
     product's: nothing here renames it back. */
  return [contents, TRANSACTIONS];
}

/**
 * The tabs one category opens on: what it holds, then what has moved through it.
 *
 * The key decides the first tab's name, and only real estate answers anything but
 * "Comptes". Optional because most callers hold one category and ask about it, while
 * `CategoryCard` builds a link for each of them and passes the key it is drawing.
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
 * Where this screen's home lives. The segment is French: it is user-visible URL.
 *
 * `/patrimoine` and not `/comptes`, because the screen is called Patrimoine: it is the
 * name of the sidebar entry that opens it and of the heading it opens on, and an address
 * saying one word while the screen says another is a small lie the reader cannot check.
 * The name is not new either -- it is the one this app minted before the hub of that name
 * was folded into this screen.
 *
 * Only the home: every page under it sits at the root, `/investissement` and not
 * `/patrimoine/investissement`. The section has few pages and each is named by a word no
 * other page of the app uses, so the prefix made every address longer and told nothing
 * apart. See `ACCOUNTS_SECTIONS` for the words that are this section's.
 */
export const ACCOUNTS_PATH = '/patrimoine';

/**
 * Whether a category tab is the one its category's own address already opens on.
 *
 * `categoryTabs` always leads with `CONTENTS_ACCOUNTS`, so this is that tab and there
 * is only ever one of it. Three places need the answer and each for its own reason:
 * `categoryTabPath` below leaves the segment off, `Accounts` redirects the long form
 * onto the short one, and the tab bar has to match this tab exactly -- its address is
 * a prefix of every sibling's, so without `end` it would light up on all five.
 */
export function isDefaultCategoryTab(tabSlug: string): boolean {
  return tabSlug === CONTENTS_ACCOUNTS.slug || tabSlug === CONTENTS_PROPERTIES.slug;
}

/**
 * One tab of one category, as an address. The routes in `App.tsx` mirror this shape.
 *
 * The first tab writes no segment: `/investissement` is that category on its Comptes
 * tab, and `/investissement/comptes` would say twice what the screen is for no reader's
 * benefit. Only the short form is ever written, so one address names that screen; the
 * long one is still a valid address and `Accounts` rewrites it onto this one.
 */
export function categoryTabPath(categoryKey: string, tabSlug: string): string {
  const category = `/${categoryKey}`;
  return isDefaultCategoryTab(tabSlug) ? category : `${category}/${tabSlug}`;
}

/**
 * The segment that tells one account's view apart from a tab of its category.
 *
 * It has to be there: without it `/investissement/<id>` would be an account id sitting
 * exactly where a tab slug sits, and the screen would have to guess which of the two it
 * was handed. French, like the rest of these paths.
 */
const ACCOUNT_SEGMENT = 'compte';

/** One tab of one account, as an address, under the category it is filed in. */
export function accountTabPath(categoryKey: string, accountId: string, tabSlug: string): string {
  return `/${categoryKey}/${ACCOUNT_SEGMENT}/${accountId}/${tabSlug}`;
}

/** The accounts of one category, and what the category is worth. */
export interface AccountCategoryGroup {
  key: string;
  label: string;
  /**
   * Every account filed under the category, archived ones included. What a reader
   * sees listed is this same array, so the total above the list always counts
   * exactly the rows under it: a subtotal answering for rows nobody can see is how
   * a table comes to disagree with its own heading.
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
 * The key the rail's first entry answers to, and the one thing it must not collide
 * with: every other entry is keyed on a category, so this is a word
 * `ACCOUNT_CATEGORIES` does not hold. It is also what `aria-labelledby` names on the home view.
 */
export const ACCOUNTS_HOME_KEY = 'apercu';

/**
 * The key of the second entry, the one crossing the envelopes: every held line at once.
 *
 * Under the same rule as the home key, and against the same list: it is a word
 * `ACCOUNT_CATEGORIES` does not hold, so `/lignes` can never be an address a category also
 * answers to. French, like every other user-visible segment here. It took over what
 * `/positions` held, one table of every line.
 */
export const ACCOUNTS_LINES_KEY = 'lignes';

/** The overview of every held line, as an address. */
export const ACCOUNTS_LINES_PATH = `/${ACCOUNTS_LINES_KEY}`;

/**
 * The key of the entry crossing the envelopes the other way: every operation at once.
 *
 * Under the same rule as the two keys above and against the same list, so `/operations`
 * can never be an address a category also answers to. It took over what `/transactions`
 * was: the reader's one ledger of operations, which sat in the sidebar beside things this
 * section already holds.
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
 * The sidebar needs it: its Patrimoine entry is `/patrimoine`, and the pages it holds are
 * no longer under that prefix, so matching the prefix alone would leave the section
 * unmarked and its categories folded on every page of it but the home.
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
 * Accounts grouped the way the product already groups them, then told apart by
 * whether the category holds things owned or debts.
 *
 * The grouping is `accountCategory`, which reads `accountCategoryOf` from the shared
 * package, so what a category holds here and what the API files under it cannot part
 * company. Debts are
 * grouped like everything else and then set aside rather than dropped: the screen
 * shows them, it just does not show them under "assets", and it never adds one into a
 * total of assets. Which categories those are is the shared predicate's answer, not a
 * list repeated here.
 *
 * Ordered by `compareCategories`, the one order the shared package holds: commonest
 * holding first, so a reader meets Comptes courants, Livrets and Actions & Fonds where
 * they meet them everywhere else in the app. It replaced a sort by weight, which was a
 * true answer to a question nobody asked twice -- the amounts are on the cards, and a
 * list whose rows move whenever a figure does is one nobody learns the shape of. The
 * accounts inside a category are still the heaviest first: that is a table, not a
 * navigation.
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
