import { compareAmounts, isLiabilityCategory, sumAmounts } from '@badlen/shared';
import { holdsLines, type AccountRow } from '../../lib/accounts';
import { accountCategory } from '../accountsTable';

/**
 * The five tabs a category opens on, in the order they are drawn, and their URL
 * segments. French on purpose: these are user-visible URL, like every other path in
 * this app. `assets` is the landing tab; the four others are named here whether they
 * are built yet or not, because the shape of the screen is what this page is, and a
 * tab appearing later would move the ones already beside it.
 */
export const CATEGORY_TABS = [
  { key: 'assets', slug: 'actifs' },
  { key: 'performance', slug: 'performance' },
  { key: 'analysis', slug: 'analyse' },
  { key: 'transactions', slug: 'transactions' },
  { key: 'distribution', slug: 'distribution' },
] as const;

export type CategoryTabKey = (typeof CATEGORY_TABS)[number]['key'];

/** Where this screen lives. The segment is French: it is user-visible URL. */
export const ACCOUNTS_V2_PATH = '/comptes-v2';

/** One tab of one category, as an address. The routes in `App.tsx` mirror this shape. */
export function categoryTabPath(categoryKey: string, tabSlug: string): string {
  return `${ACCOUNTS_V2_PATH}/${categoryKey}/${tabSlug}`;
}

/**
 * The segment that tells one account's view apart from a tab of its category.
 *
 * It has to be there: without it `/comptes-v2/investissement/<id>` would be an
 * account id sitting exactly where a tab slug sits, and the screen would have to
 * guess which of the two it was handed. French, like the rest of these paths.
 */
const ACCOUNT_SEGMENT = 'compte';

/** One tab of one account, as an address, under the category it is filed in. */
export function accountTabPath(categoryKey: string, accountId: string, tabSlug: string): string {
  return `${ACCOUNTS_V2_PATH}/${categoryKey}/${ACCOUNT_SEGMENT}/${accountId}/${tabSlug}`;
}

/**
 * The two tabs an account holding no lines could never fill, whatever is added to it.
 *
 * `distribution` answers what share of the account each of its lines is, and an
 * account whose value is one stated balance has one line: the answer is a hundred
 * percent, drawn as a full bar, and it says nothing. `analysis` answers sector and
 * geography exposure, which are properties of held securities and of nothing else.
 *
 * They are hidden on such an account rather than shown with an apology, and that is
 * the one place this screen departs from the four pending tabs above: those are empty
 * until somebody builds them, which is a promise being kept late. These two would be
 * empty forever, and a tab that can never answer its own name is worse than a tab
 * that is not there. `performance` and `transactions` stay: a balance has a history
 * to compare and a current account is exactly where movements live.
 */
const NO_LINES_CANNOT_ANSWER = new Set<CategoryTabKey>(['analysis', 'distribution']);

/**
 * The tabs one account opens on: the same five as its category, minus the ones its own
 * shape can never fill. Same order, same labels, so a reader who has learnt the bar on
 * a category finds it again on a compte.
 */
export function accountTabs(type: string): readonly (typeof CATEGORY_TABS)[number][] {
  if (holdsLines(type)) return CATEGORY_TABS;
  return CATEGORY_TABS.filter((it) => !NO_LINES_CANNOT_ANSWER.has(it.key));
}

/** The accounts of one category, and what the category is worth. */
export interface AccountCategoryGroup {
  key: string;
  label: string;
  /**
   * Every account filed under the category, archived ones included. What a reader
   * sees listed is this same array, so the total above the list always counts
   * exactly the rows under it: a subtotal answering for rows nobody can see is how
   * the older table came to disagree with its own heading.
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
 * Accounts grouped the way the product already groups them, then told apart by
 * whether the category holds things owned or debts.
 *
 * The grouping is `accountCategory`, the same one the current accounts table uses, so
 * the two screens cannot disagree about which category an account is in. Debts are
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
