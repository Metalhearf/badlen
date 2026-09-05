import { ACCOUNT_CATEGORY, compareAmounts, isLiabilityCategory, sumAmounts } from '@badlen/shared';
import { holdsLines, type AccountRow } from '../../lib/accounts';
import { categoryLabel } from '../../lib/assetClasses';
import { CATEGORY_ICON, IconLayers, IconLines, IconList, type AppIcon } from '../icons';

/** Account category key + its label in the reader's language, from the type. */
function accountCategory(type: string): { key: string; label: string } {
  const key = ACCOUNT_CATEGORY[type] ?? 'autre';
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
export type CategoryTabKey = 'assets' | 'transactions';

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
const CONTENTS_LINES: DetailTab = { key: 'assets', slug: 'actifs', labelKey: 'lines' };
const CONTENTS_DETAILS: DetailTab = { key: 'assets', slug: 'details', labelKey: 'details' };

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
 * ledger at /comptes/operations reads, and it reads nothing else.
 *
 * The slug stays `transactions`: it is a user-visible address and it is in bookmarks.
 * The key it switches on stays `transactions` too, which is the shape of the route.
 */
const TRANSACTIONS: DetailTab = {
  key: 'transactions',
  slug: 'transactions',
  labelKey: 'movements',
};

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
  return [contents, TRANSACTIONS];
}

/** The tabs one category opens on: what it holds, then what has moved through it. */
export function categoryTabs(): DetailTab[] {
  return detailTabs(CONTENTS_ACCOUNTS);
}

/** The tabs one account opens on, its first named for the shape of this account. */
export function accountTabs(account: AccountRow): DetailTab[] {
  return detailTabs(holdsLines(account.type) ? CONTENTS_LINES : CONTENTS_DETAILS);
}

/** Where this screen lives. The segment is French: it is user-visible URL. */
export const ACCOUNTS_PATH = '/comptes';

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
  return tabSlug === CONTENTS_ACCOUNTS.slug;
}

/**
 * One tab of one category, as an address. The routes in `App.tsx` mirror this shape.
 *
 * The first tab writes no segment: `/comptes/investissement` is that category on its
 * Comptes tab, and `/comptes/investissement/comptes` would carry the same word twice
 * for no reader's benefit. Only the short form is ever written, so one address names
 * that screen; the long one is still a valid
 * address and `Accounts` redirects it here, because it is in bookmarks.
 */
export function categoryTabPath(categoryKey: string, tabSlug: string): string {
  const category = `${ACCOUNTS_PATH}/${categoryKey}`;
  return isDefaultCategoryTab(tabSlug) ? category : `${category}/${tabSlug}`;
}

/**
 * The segment that tells one account's view apart from a tab of its category.
 *
 * It has to be there: without it `/comptes/investissement/<id>` would be an
 * account id sitting exactly where a tab slug sits, and the screen would have to
 * guess which of the two it was handed. French, like the rest of these paths.
 */
const ACCOUNT_SEGMENT = 'compte';

/** One tab of one account, as an address, under the category it is filed in. */
export function accountTabPath(categoryKey: string, accountId: string, tabSlug: string): string {
  return `${ACCOUNTS_PATH}/${categoryKey}/${ACCOUNT_SEGMENT}/${accountId}/${tabSlug}`;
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
 * with: every other entry is keyed on a category, so this is a word `ACCOUNT_CATEGORY`
 * does not map anything to. It is also what `aria-labelledby` names on the home view.
 */
export const ACCOUNTS_HOME_KEY = 'apercu';

/**
 * The key of the second entry, the one crossing the envelopes: every held line at once.
 *
 * Under the same rule as the home key, and against the same list: it is a word
 * `ACCOUNT_CATEGORY` maps nothing to, so `/comptes/lignes` can never be an address a
 * category also answers to. French, like every other user-visible segment here, and it is
 * where `/positions` now lands: that page held one table of every line, and a bookmark on
 * it has to come out on the screen that took it over rather than on a list of categories.
 */
export const ACCOUNTS_LINES_KEY = 'lignes';

/** The overview of every held line, as an address. */
export const ACCOUNTS_LINES_PATH = `${ACCOUNTS_PATH}/${ACCOUNTS_LINES_KEY}`;

/**
 * The key of the entry crossing the envelopes the other way: every operation at once.
 *
 * Under the same rule as the two keys above and against the same list, so
 * `/comptes/operations` can never be an address a category also answers to. It is where
 * `/transactions` now lands: that page was the reader's one ledger of operations, it sat
 * in the sidebar beside things this section already holds, and a bookmark on it has to
 * come out on the screen that took it over rather than on a list of categories.
 */
export const ACCOUNTS_OPERATIONS_KEY = 'operations';

/** The ledger of every operation, as an address. */
export const ACCOUNTS_OPERATIONS_PATH = `${ACCOUNTS_PATH}/${ACCOUNTS_OPERATIONS_KEY}`;

/** One entry of the rail: a place in this section, as a link. */
export interface AccountRailEntry {
  key: string;
  label: string;
  to: string;
  /**
   * The drawing beside the label, never instead of it: the name stays, in the column
   * and in the row of chips the rail becomes below `xl` alike. The component rather
   * than an element, so the one caller decides the size and marks it `aria-hidden` --
   * this file is read by tests that never render a thing.
   */
  icon: AppIcon;
  /** True of the home entry alone: every other address hangs off it. */
  end?: boolean;
  /** True of the first debt category: see the entry that sets it, and `TabItem`. */
  startsGroup?: boolean;
}

/**
 * The rail beside this section: its home, the two readings that cross every envelope, then
 * one entry per category the reader has.
 *
 * Deduced from the reader's own accounts and never listed here, which settles what an
 * empty category becomes: it is absent. It has no card on the home page and no accounts
 * under it, and `/comptes/<key>` for it is redirected straight back to the list, so a
 * greyed entry would be a link to an address that bounces -- unreachable at the keyboard,
 * and announced to a screen reader as a tab that cannot be opened. This file already
 * states the rule for the tabs one level down ("A tab drawn over nothing is worse than
 * one that is not there"), and a rail entry is the same promise a level up. A reader who
 * buys their first bitcoin gains the Crypto entry on the same render.
 *
 * Debt categories come after the asset ones and in the same order the home page draws
 * them, rather than being left out. The rail's whole job is that wherever the reader is
 * under /comptes, one entry is lit: drop the debts and a reader inside their mortgage
 * gets a rail with nothing selected, which reads as a broken control rather than as a
 * category the rail declines to list.
 *
 * The address is the category itself: `/comptes/crypto` is what stays matched while the
 * reader moves between that category's two tabs and into an account of it. It is also
 * that category's first tab, since `categoryTabPath` leaves the default tab's segment
 * off, so the rail reaches the screen it points at with no redirect at all.
 */
export function accountsRail(
  split: CategorySplit,
  labels: { home: string; lines: string; operations: string },
): AccountRailEntry[] {
  const holders = [...split.assets, ...split.liabilities].flatMap((g) => g.accounts);
  return [
    // `IconLayers` is the sidebar's own /comptes drawing, and that is the reason for it
    // rather than an objection to it: this entry is that same address, so the reader who
    // clicked the menu finds the mark they clicked at the top of the rail. The rule
    // `categoryIcons.test.tsx` holds is about a *different* thing borrowing a sidebar
    // drawing, which is the opposite case.
    { key: ACCOUNTS_HOME_KEY, label: labels.home, to: ACCOUNTS_PATH, icon: IconLayers, end: true },
    // Second and not third, ahead of the lines: this entry is always drawn and that one is
    // not, so putting the conditional one last is what keeps a fixed entry at a fixed place
    // in the rail rather than at the second or the third row depending on whether the
    // reader happens to hold a security.
    //
    // Always drawn, and it is the one entry here that is not asked what it would have to
    // list. The rule one level down -- an entry drawn over nothing promises an answer and
    // hands back an apology -- is about an address that bounces: an empty category is
    // redirected straight back to the list. This one answers, with the ledger's own
    // first-run card naming the gesture that fills it, which is the way in and not an
    // apology. Asking first would also cost a request nothing else on this screen needs,
    // since what a reader owns says nothing about what has moved through it.
    //
    // `IconList` is the drawing the sidebar gave /transactions for as long as that address
    // was a page, so the reader who used to click it finds the same mark here.
    {
      key: ACCOUNTS_OPERATIONS_KEY,
      label: labels.operations,
      to: ACCOUNTS_OPERATIONS_PATH,
      icon: IconList,
    },
    // Only once there is a line to list, on the rule this file already states one level
    // down: an entry drawn over nothing promises an answer and hands back an apology. A
    // reader whose accounts are all livrets never sees it; the day they open a PEA and
    // buy their first ETF it is there on the same render.
    ...(holdsAnyLine(holders)
      ? [{ key: ACCOUNTS_LINES_KEY, label: labels.lines, to: ACCOUNTS_LINES_PATH, icon: IconLines }]
      : []),
    ...[...split.assets, ...split.liabilities].map((group, i) => ({
      key: group.key,
      label: group.label,
      to: `${ACCOUNTS_PATH}/${group.key}`,
      // The rail draws a break here, because the screen this entry opens draws one: the
      // overview files debts under a heading of their own, under a paragraph explaining
      // that a debt is not an asset and enters no share of anything. In the rail they
      // simply followed the assets, so the tenth chip read as a ninth category. First of
      // the liabilities and only where there are two kinds to tell apart: a reader who
      // owes nothing, and one who owns nothing but debts, each get one kind of entry and
      // a rule over a single group separates nothing.
      startsGroup: split.assets.length > 0 && i === split.assets.length,
      // Exactly the drawing this category's card carries a few centimetres to the right,
      // read from the one table that holds them. A second choice made here would leave
      // the rail and the card naming the same category with two marks, which costs the
      // reader more than no mark at all. Same fallback as the card's: a category the API
      // grows before the web app hears about it is "something else", and drawn as such.
      icon: CATEGORY_ICON[group.key] ?? CATEGORY_ICON.autre!,
    })),
  ];
}

/** Whether this reader holds a line at all, which is what the entry above depends on. */
export function holdsAnyLine(accounts: AccountRow[]): boolean {
  return accounts.some((it) => holdsLines(it.type));
}

/**
 * Accounts grouped the way the product already groups them, then told apart by
 * whether the category holds things owned or debts.
 *
 * The grouping is `accountCategory`, which reads `ACCOUNT_CATEGORY` from the shared
 * package, so what a category holds here and what the API files under it cannot part
 * company. Debts are
 * grouped like everything else and then set aside rather than dropped: the screen
 * shows them, it just does not show them under "assets", and it never adds one into a
 * total of assets. Which categories those are is the shared predicate's answer, not a
 * list repeated here.
 *
 * Ordered by weight rather than by name, because what the list of categories answers
 * is what the reader's wealth is made of. Debts sort the other way round on the same
 * comparison, so the largest debt leads them.
 */
export function splitAccountsByCategory(accounts: AccountRow[]): CategorySplit {
  const byCategory = new Map<string, AccountRow[]>();
  for (const account of accounts) {
    const { key } = accountCategory(account.type);
    const rows = byCategory.get(key);
    if (rows) rows.push(account);
    else byCategory.set(key, [account]);
  }

  const groups = [...byCategory.entries()].map<AccountCategoryGroup>(([key, rows]) => ({
    key,
    label: accountCategory(rows[0]!.type).label,
    accounts: [...rows].sort((x, y) => compareAmounts(y.valueEur, x.valueEur)),
    total: sumAmounts(rows.map((a) => a.valueEur)),
  }));

  const assets = groups
    .filter((g) => !isLiabilityCategory(g.key))
    .sort((x, y) => compareAmounts(y.total, x.total));
  const liabilities = groups
    .filter((g) => isLiabilityCategory(g.key))
    .sort((x, y) => compareAmounts(x.total, y.total));

  return { assets, liabilities, assetTotal: sumAmounts(assets.map((g) => g.total)) };
}
