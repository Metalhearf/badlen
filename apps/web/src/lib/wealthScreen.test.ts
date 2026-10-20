// @vitest-environment node
// Nothing here renders: these are the rules the screen is built on, read straight.
import { describe, expect, it } from 'vitest';
import { ACCOUNT_CATEGORIES, isLiabilityCategory } from '@badlen/shared';
import type { AccountRow } from './accounts';
import {
  accountTabPath,
  accountTabs,
  categoryTabPath,
  categoryTabs,
  isDefaultCategoryTab,
  netWorthOf,
  POCKET_OF,
  pocketOf,
  splitAccountsByCategory,
  splitIntoPockets,
} from './wealthScreen';

/**
 * How a perimeter names its tabs and its addresses.
 *
 * Two rules meet in this file and each one is a sentence the product says out loud:
 * **a tab is named for what it lists**, and **the first tab writes no segment**. The
 * first is why one function answers four different names for the same tab key, and the
 * second is why an address can be one segment shorter than the tab it opens.
 *
 * They are asserted here rather than through a rendered screen because they are decided
 * here: `Accounts`, `RealEstate`, `WealthOverview` and `AccountDetail` all read this file,
 * and a change made for one of them lands on the other three.
 */

function account(over: Partial<AccountRow> = {}): AccountRow {
  return {
    id: 'acc-1',
    name: 'PEA Parquet Direct',
    type: 'pea',
    institution: null,
    currency: 'EUR',
    assetClass: 'equities',
    valueEur: '8000.00',
    archived: false,
    realEstateKind: null,
    ...over,
  } as unknown as AccountRow;
}

const slugs = (tabs: { slug: string }[]) => tabs.map((it) => it.slug);
const labels = (tabs: { labelKey: string }[]) => tabs.map((it) => it.labelKey);

describe('the first tab is named for what it lists', () => {
  it('lists accounts on an ordinary category', () => {
    expect(labels(categoryTabs('investissement'))).toEqual(['accounts', 'movements']);
  });

  /**
   * Except on real estate, which lists walls.
   *
   * Every property IS an account filed under `immobilier`, so calling that tab "Comptes"
   * named the storage rather than the thing on screen: a surface, an address, a loan. The
   * three shapes below already followed that rule at the account level; this is the same
   * rule one level up, and the last place that still broke it.
   */
  it('lists properties on the real-estate category', () => {
    expect(labels(categoryTabs('immobilier'))).toEqual(['properties', 'movements']);
    expect(slugs(categoryTabs('immobilier'))[0]).toBe('biens');
  });

  it('lists lines on an account holding securities, and details on one that holds none', () => {
    expect(labels(accountTabs(account()))[0]).toBe('lines');
    expect(labels(accountTabs(account({ type: 'savings' } as Partial<AccountRow>)))[0]).toBe(
      'details',
    );
  });
});

describe('the tabs an account offers', () => {
  it('always ends on its settings, and offers no tax tab unasked', () => {
    expect(slugs(accountTabs(account()))).toEqual(['lignes', 'mouvements', 'reglages']);
  });

  /* A tab over nothing promises an answer and hands back an apology: the tax tab is drawn
     only where there is a latent gain to estimate, which only the caller holding the lines
     can say. */
  it('adds the tax tab exactly when the caller says there is one to draw', () => {
    expect(slugs(accountTabs(account(), { taxable: true }))).toEqual([
      'lignes',
      'mouvements',
      'fiscalite',
      'reglages',
    ]);
  });
});

describe('the first tab writes no segment', () => {
  it('leaves it off for a category, whichever of its two names that tab carries', () => {
    expect(categoryTabPath('investissement', 'comptes')).toBe('/investissement');
    expect(categoryTabPath('immobilier', 'biens')).toBe('/immobilier');
    expect(isDefaultCategoryTab('comptes')).toBe(true);
    expect(isDefaultCategoryTab('biens')).toBe(true);
    expect(isDefaultCategoryTab('mouvements')).toBe(false);
  });

  it('writes it for every other tab', () => {
    expect(categoryTabPath('investissement', 'mouvements')).toBe('/investissement/mouvements');
  });

  /* An account is not a category: its id sits exactly where a tab slug would, so the
     segment that tells them apart is always written. */
  it('keeps the segment that tells an account from a tab', () => {
    expect(accountTabPath('investissement', 'acc-1', 'lignes')).toBe(
      '/investissement/compte/acc-1/lignes',
    );
  });
});

/**
 * Paper real estate is filed apart from walls.
 *
 * A thousand euros of SCPI sat in a category of houses and was counted with them, though
 * `realEstateKind` already told the two apart and /immobilier already split its own page
 * on it. One key, and no new column.
 */
describe('where a share of paper real estate is filed', () => {
  const walls = account({
    id: 'acc-walls',
    type: 'real_estate',
    assetClass: 'real_estate',
    realEstateKind: 'residence_principale',
  } as Partial<AccountRow>);
  const paper = account({
    id: 'acc-paper',
    name: 'SCPI Pierre Tranquille',
    type: 'real_estate',
    assetClass: 'real_estate',
    realEstateKind: 'scpi',
  } as Partial<AccountRow>);

  it('files it under its own category, and never with the walls', () => {
    const split = splitAccountsByCategory([walls, paper]);
    const keys = split.assets.map((g) => g.key);
    expect(keys).toContain('papier');
    expect(keys).toContain('immobilier');

    const under = (key: string) =>
      split.assets.find((g) => g.key === key)!.accounts.map((a) => a.id);
    expect(under('papier')).toEqual(['acc-paper']);
    expect(under('immobilier')).toEqual(['acc-walls']);
  });
});

/**
 * The pockets, which are a product decision and not a reading of the data: nothing on an
 * account says how fast it turns back into money, so `POCKET_OF` says it for every
 * category at once.
 */
describe('which pocket a category falls in', () => {
  it('names one for every category the shared package has, debts aside', () => {
    // A category added there must be filed by hand. The fallback keeps the screen
    // standing meanwhile; this is what makes somebody choose rather than inherit it.
    const unfiled = ACCOUNT_CATEGORIES.filter(
      (key) => !isLiabilityCategory(key) && POCKET_OF[key] === undefined,
    );
    expect(unfiled).toEqual([]);
  });

  it('files a category it does not know with the tied-up, which promises nothing', () => {
    expect(pocketOf('un-truc-que-personne-na-encore-invente')).toBe('immobilise');
  });

  it('orders the pockets nearest to hand first, and the families inside by weight', () => {
    const split = splitAccountsByCategory([
      account({ id: 'a', type: 'pea', valueEur: '1000.00' }),
      account({ id: 'b', type: 'crypto_wallet', assetClass: 'crypto', valueEur: '4000.00' }),
      account({ id: 'c', type: 'savings', assetClass: 'cash', valueEur: '500.00' }),
    ]);
    const pockets = splitIntoPockets(split.assets);
    expect(pockets.map((p) => p.key)).toEqual(['disponible', 'investi']);
    // The crypto outweighs the PEA, so it leads its pocket even though the shared order
    // puts investments first everywhere else.
    expect(pockets[1]!.groups.map((g) => g.key)).toEqual(['crypto', 'investissement']);
    expect(pockets[1]!.total).toBe('5000.00');
  });
});

/**
 * The three figures the home leads with. The debts are stated positively there, so the
 * page writes its own minus sign, and they are never taken off a share of the assets.
 */
describe('the net worth of the screen', () => {
  it('states what is owed positively, and takes it off the gross', () => {
    const split = splitAccountsByCategory([
      account({ id: 'a', type: 'pea', valueEur: '8000.00' }),
      account({ id: 'b', type: 'loan', assetClass: 'other', valueEur: '-3000.00' }),
    ]);
    expect(netWorthOf(split)).toEqual({
      gross: '8000.00',
      liabilities: '3000.00',
      net: '5000.00',
    });
    // And the debt is still outside the denominator every share divides by.
    expect(split.assetTotal).toBe('8000.00');
  });

  it('gives a reader who owes nothing a net equal to the gross', () => {
    const split = splitAccountsByCategory([account({ id: 'a', type: 'pea', valueEur: '8000.00' })]);
    expect(netWorthOf(split)).toEqual({ gross: '8000.00', liabilities: '0.00', net: '8000.00' });
  });
});
