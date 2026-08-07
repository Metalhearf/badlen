import { compareAmounts, isLiabilityCategory, sumAmounts } from '@badlen/shared';
import type { AccountRow } from '../../lib/accounts';
import { accountCategory } from '../accountsTable';

/**
 * The five tabs a category opens on, in the order they are drawn, and their URL
 * segments. French on purpose: these are user-visible URL, like every other path in
 * this app. `assets` is the landing tab and the only one built so far; the four
 * others are named here because the shape of the screen is what this page is, and a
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
