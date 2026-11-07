import {
  ACCOUNT_CATEGORIES,
  accountCategoryOf,
  compareAmounts,
  compareCategories,
  isLiabilityCategory,
  subtractAmounts,
  sumAmounts,
} from '@badlen/shared';
import { holdsLines, type AccountRow } from './accounts';
import { categoryLabel, CATEGORY_COLOR } from './assetClasses';
import { formatPercent } from './format';

/** A share in whole percent, with one decimal under 1 % so a held family never reads 0 %. */
export function sharePercent(ratio: number): string {
  const pct = ratio * 100;
  return formatPercent(pct, pct < 1 ? 1 : 0);
}

/** Every category, labelled, including those the reader holds no account in. */
export function categoryOptions(): { value: string; label: string }[] {
  return ACCOUNT_CATEGORIES.map((key) => ({ value: key, label: categoryLabel(key) }));
}

/**
 * The key the panel switches on. The first tab's slug and label change with what it lists;
 * Performance, Distribution and Analyse are rows of it (`DetailRows`), not tabs.
 */
export type CategoryTabKey = 'assets' | 'transactions' | 'fiscal' | 'settings';

export interface DetailTab {
  key: CategoryTabKey;
  /** User-visible URL segment, so French. */
  slug: string;
  /** What the bar reads, under `accounts.tab.`. */
  labelKey: string;
}

/** The first tab, named for what it lists: a category's accounts, an account's lines, or nothing. */
const CONTENTS_ACCOUNTS: DetailTab = { key: 'assets', slug: 'comptes', labelKey: 'accounts' };
const CONTENTS_LINES: DetailTab = { key: 'assets', slug: 'lignes', labelKey: 'lines' };
const CONTENTS_DETAILS: DetailTab = { key: 'assets', slug: 'details', labelKey: 'details' };
const CONTENTS_PROPERTIES: DetailTab = { key: 'assets', slug: 'biens', labelKey: 'properties' };

/** The word for what a list counts, since one table component draws them all. */
export interface ListedThing {
  /** `{{count}} compte` or `{{count}} ligne`, beside the word Total. */
  countKey: string;
  /** What a search that matches nothing says it matched none of. */
  noMatchKey: string;
}

export const LISTS_ACCOUNTS: ListedThing = {
  countKey: 'accounts.accountCount',
  noMatchKey: 'accounts.assets.noMatchAccounts',
};

export const LISTS_LINES: ListedThing = {
  countKey: 'accounts.lineCount',
  noMatchKey: 'accounts.assets.noMatchLines',
};

/** "Mouvements": operations, orders and balance variations, of which "opération" is only one. */
const TRANSACTIONS: DetailTab = {
  key: 'transactions',
  slug: 'mouvements',
  labelKey: 'movements',
};

const SETTINGS: DetailTab = { key: 'settings', slug: 'reglages', labelKey: 'settings' };

/** Only for an account with a latent tax to estimate (`hasFiscalEstimate`). */
const FISCAL: DetailTab = { key: 'fiscal', slug: 'fiscalite', labelKey: 'fiscal' };

/** Which optional rows the first tab draws; Performance is always drawn. */
export interface RowsShown {
  /** Needs at least one part to divide. */
  distribution: boolean;
  /** Needs held securities. */
  analysis: boolean;
}

export function categoryRows(accounts: AccountRow[]): RowsShown {
  return {
    distribution: accounts.length > 0,
    analysis: accounts.some((it) => holdsLines(it.type)),
  };
}

export function accountRows(account: AccountRow): RowsShown {
  const lines = holdsLines(account.type);
  return { distribution: lines, analysis: lines };
}

export function categoryTabs(categoryKey?: string): DetailTab[] {
  return [categoryKey === 'immobilier' ? CONTENTS_PROPERTIES : CONTENTS_ACCOUNTS, TRANSACTIONS];
}

/** `shows.taxable` is decided by the caller, the one place that holds the lines. */
export function accountTabs(account: AccountRow, shows: { taxable?: boolean } = {}): DetailTab[] {
  const contents = holdsLines(account.type) ? CONTENTS_LINES : CONTENTS_DETAILS;
  return [contents, TRANSACTIONS, ...(shows.taxable ? [FISCAL] : []), SETTINGS];
}

/** The tab a category's bare address opens on, so its path omits the slug. */
export function isDefaultCategoryTab(tabSlug: string): boolean {
  return tabSlug === CONTENTS_ACCOUNTS.slug || tabSlug === CONTENTS_PROPERTIES.slug;
}

/** The routes in `App.tsx` mirror this shape. */
export function categoryTabPath(categoryKey: string, tabSlug: string): string {
  const category = `/${categoryKey}`;
  return isDefaultCategoryTab(tabSlug) ? category : `${category}/${tabSlug}`;
}

/** Keeps an account id from sitting where a category's tab slug sits. */
const ACCOUNT_SEGMENT = 'compte';

export function accountTabPath(categoryKey: string, accountId: string, tabSlug: string): string {
  return `/${categoryKey}/${ACCOUNT_SEGMENT}/${accountId}/${tabSlug}`;
}

/** For a link that cannot know the slug of the account's first tab. */
export function accountPath(categoryKey: string, accountId: string): string {
  return `/${categoryKey}/${ACCOUNT_SEGMENT}/${accountId}`;
}

export interface AccountCategoryGroup {
  key: string;
  label: string;
  /** Archived accounts included, so the total counts exactly the rows listed. */
  accounts: AccountRow[];
  total: string;
}

export interface CategorySplit {
  assets: AccountCategoryGroup[];
  liabilities: AccountCategoryGroup[];
  /** The denominator of every share on the screen. */
  assetTotal: string;
}

/** Must not be a key of `ACCOUNT_CATEGORIES`, which every other destination is keyed on. */
export const ACCOUNTS_HOME_KEY = 'apercu';

export function holdsAnyLine(accounts: AccountRow[]): boolean {
  return accounts.some((it) => holdsLines(it.type));
}

/**
 * Accounts by category (`accountCategoryOf`, as the API files them), debts set apart.
 * Categories in the fixed `compareCategories` order, accounts heaviest first.
 */
export function splitAccountsByCategory(accounts: AccountRow[]): CategorySplit {
  const byCategory = new Map<string, AccountRow[]>();
  for (const account of accounts) {
    const key = accountCategoryOf(account);
    const rows = byCategory.get(key);
    if (rows) rows.push(account);
    else byCategory.set(key, [account]);
  }

  const groups = [...byCategory.entries()].map<AccountCategoryGroup>(([key, rows]) => ({
    key,
    label: categoryLabel(key),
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

/**
 * The home's three pockets, from the money nearest to hand to the furthest.
 *
 * @contract The set this module accepts; `splitIntoPockets` below walks it, and
 * `tools/demo-series.mjs` reads it through an import knip cannot follow.
 */
export const WEALTH_POCKETS = ['available', 'invested', 'locked'] as const;

export type WealthPocket = (typeof WEALTH_POCKETS)[number];

/**
 * A product decision: nothing in the data says how fast an asset turns back into money.
 * Crowdlending is locked (no market before maturity); paper real estate has one.
 */
export const POCKET_OF: Readonly<Record<string, WealthPocket>> = {
  courant: 'available',
  livret: 'available',
  investissement: 'invested',
  crypto: 'invested',
  papier: 'invested',
  immobilier: 'locked',
  crowdlending: 'locked',
  objets: 'locked',
  autre: 'locked',
};

/** Unnamed falls to `locked`, which promises nothing; the test names every category. */
export function pocketOf(categoryKey: string): WealthPocket {
  return POCKET_OF[categoryKey] ?? 'locked';
}

/** How much `--ink` a pocket's shade takes over the card, in liquidity order. */
const POCKET_INK: Record<WealthPocket, number> = { available: 30, invested: 55, locked: 80 };

/** A step of `--ink`, never a chart hue, so a pocket cannot pass for a family. */
export function pocketShade(pocket: WealthPocket): string {
  return `color-mix(in srgb, var(--ink) ${POCKET_INK[pocket]}%, var(--surface))`;
}

/** A family's chart hue in ring, legend and statement alike; never a text ground. */
export function familyHue(categoryKey: string): string {
  return CATEGORY_COLOR[categoryKey] ?? 'var(--c-other)';
}

export interface PocketGroup {
  key: WealthPocket;
  /** Heaviest first. */
  groups: AccountCategoryGroup[];
  total: string;
}

/** The asset categories in their pockets, a pocket nobody holds anything in left out. */
export function splitIntoPockets(assets: AccountCategoryGroup[]): PocketGroup[] {
  return WEALTH_POCKETS.map((key) => {
    const groups = assets
      .filter((g) => pocketOf(g.key) === key)
      .sort((x, y) => compareAmounts(y.total, x.total));
    return { key, groups, total: sumAmounts(groups.map((g) => g.total)) };
  }).filter((p) => p.groups.length > 0);
}

export interface NetWorth {
  gross: string;
  /** Positive, so the page writes the minus sign itself. */
  liabilities: string;
  net: string;
}

/** Read off the listed accounts rather than `/dashboard`, so the total matches its rows. */
export function netWorthOf(split: CategorySplit): NetWorth {
  // Liability groups carry their debt negatively, the way the API states the account.
  const owed = sumAmounts(split.liabilities.map((g) => g.total));
  return {
    gross: split.assetTotal,
    liabilities: subtractAmounts('0', owed),
    net: sumAmounts([split.assetTotal, owed]),
  };
}
