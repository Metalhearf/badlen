// @vitest-environment node
// Nothing here renders: these are the rules the screen is built on, read straight.
import { describe, expect, it } from 'vitest';
import type { AccountRow } from '../../lib/accounts';
import {
  accountTabPath,
  accountTabs,
  categoryTabPath,
  categoryTabs,
  isDefaultCategoryTab,
  splitAccountsByCategory,
} from './categories';

/**
 * How a perimeter names its tabs and its addresses.
 *
 * Two rules meet in this file and each one is a sentence the product says out loud:
 * **a tab is named for what it lists**, and **the first tab writes no segment**. The
 * first is why one function answers four different names for the same tab key, and the
 * second is why an address can be one segment shorter than the tab it opens.
 *
 * They are asserted here rather than through a rendered screen because they are decided
 * here: `Accounts`, `RealEstate`, `CategoryCard` and `AccountDetail` all read this file,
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
    expect(categoryTabPath('investissement', 'comptes')).toBe('/patrimoine/investissement');
    expect(categoryTabPath('immobilier', 'biens')).toBe('/patrimoine/immobilier');
    expect(isDefaultCategoryTab('comptes')).toBe(true);
    expect(isDefaultCategoryTab('biens')).toBe(true);
    expect(isDefaultCategoryTab('mouvements')).toBe(false);
  });

  it('writes it for every other tab', () => {
    expect(categoryTabPath('investissement', 'mouvements')).toBe(
      '/patrimoine/investissement/mouvements',
    );
  });

  /* An account is not a category: its id sits exactly where a tab slug would, so the
     segment that tells them apart is always written. */
  it('keeps the segment that tells an account from a tab', () => {
    expect(accountTabPath('investissement', 'acc-1', 'lignes')).toBe(
      '/patrimoine/investissement/compte/acc-1/lignes',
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
