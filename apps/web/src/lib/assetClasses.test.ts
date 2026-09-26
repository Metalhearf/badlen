// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ASSET_CLASSES } from '@badlen/shared';
import {
  assetClassLabel,
  accountTypeLabel,
  categoryLabel,
  ASSET_CLASS_COLOR,
  CATEGORY_COLOR,
  PALETTE,
} from './assetClasses';
import { PREF_LANG_KEY } from './preferences';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

/** The labels follow the stored language preference, so the tests set it. */
function setLang(lang: 'fr' | 'en') {
  // Written JSON-encoded, the way the settings form writes it.
  localStorage.setItem(PREF_LANG_KEY, JSON.stringify(lang));
}

describe('domain labels', () => {
  afterEach(() => localStorage.removeItem(PREF_LANG_KEY));

  it('reads asset classes in French', () => {
    setLang('fr');
    expect(assetClassLabel('cash')).toBe('Liquidités');
    expect(assetClassLabel('equities')).toBe('Actions / ETF');
    expect(assetClassLabel('real_estate')).toBe('Immobilier');
  });

  it('reads asset classes in English', () => {
    setLang('en');
    expect(assetClassLabel('cash')).toBe('Cash');
    expect(assetClassLabel('equities')).toBe('Equities / ETFs');
    expect(assetClassLabel('real_estate')).toBe('Real estate');
  });

  it('falls back to French when no preference is stored', () => {
    expect(assetClassLabel('cash')).toBe('Liquidités');
  });

  it('translates account types, keeping the French product names', () => {
    setLang('en');
    expect(accountTypeLabel('checking')).toBe('Current account');
    expect(accountTypeLabel('loan')).toBe('Loan / liability');
    // PEA and assurance-vie are French wrappers: their names are not translated.
    expect(accountTypeLabel('pea')).toBe('PEA');
  });

  it('translates account categories', () => {
    setLang('en');
    expect(categoryLabel('investissement')).toBe('Stocks & funds');
    expect(categoryLabel('passif')).toBe('Loans / liabilities');
  });

  it('returns the key itself for an unknown value', () => {
    expect(assetClassLabel('unheard-of')).toBe('unheard-of');
    expect(categoryLabel('unheard-of')).toBe('unheard-of');
    expect(accountTypeLabel('unheard-of')).toBe('unheard-of');
  });

  it('labels every asset class in both languages', () => {
    for (const lang of ['fr', 'en'] as const) {
      setLang(lang);
      for (const c of ASSET_CLASSES) {
        expect(assetClassLabel(c), `${c} in ${lang}`).not.toBe(c);
      }
    }
  });
});

describe('ASSET_CLASS_COLOR', () => {
  it('maps each asset class to a CSS variable', () => {
    expect(ASSET_CLASS_COLOR.cash).toBe('var(--c-cash)');
    expect(ASSET_CLASS_COLOR.crypto).toBe('var(--c-crypto)');
    expect(ASSET_CLASS_COLOR.real_estate).toBe('var(--c-real-estate)');
  });

  it('covers every asset class', () => {
    expect(Object.keys(ASSET_CLASS_COLOR).sort()).toEqual([...ASSET_CLASSES].sort());
  });
});

describe('CATEGORY_COLOR', () => {
  it('maps account categories to chart tokens, never to a status colour', () => {
    expect(CATEGORY_COLOR.investissement).toBe('var(--c-equities)');
    expect(CATEGORY_COLOR.courant).toBe('var(--c-cash)');
    expect(CATEGORY_COLOR.livret).toBe('var(--c-livret)');
    // liabilities are a series like any other, so they get a categorical token
    // rather than --negative, which is reserved for polarity
    expect(CATEGORY_COLOR.passif).toBe('var(--c-liability)');
    expect(Object.values(CATEGORY_COLOR)).not.toContain('var(--negative)');
  });

  /**
   * The two views of the same money now agree. The ring by category has always drawn a
   * crowdlending account in the bonds hue; what disagreed was the asset class, which
   * filed it under real estate until `accountAssetClass` was corrected. Pinned here so
   * that moving one of the two without the other is a red test rather than a screen
   * where the same account changes colour when the grouping changes.
   */
  it('draws a crowdlending account in the hue of the class it now belongs to', () => {
    expect(CATEGORY_COLOR.crowdlending).toBe(ASSET_CLASS_COLOR.bonds);
    expect(CATEGORY_COLOR.immobilier).toBe(ASSET_CLASS_COLOR.real_estate);
  });
});

describe('PALETTE', () => {
  it('exposes ten distinct segment colours', () => {
    expect(PALETTE).toHaveLength(10);
    expect(new Set(PALETTE).size).toBe(PALETTE.length);
  });
});

// Guards the bug this pass fixed: the settings form JSON-encodes the language, so
// a reader that compared the raw value to 'en' silently stayed in French.
describe('language preference', () => {
  beforeEach(() => localStorage.removeItem(PREF_LANG_KEY));

  it('honours the JSON-encoded form written by the settings form', () => {
    localStorage.setItem(PREF_LANG_KEY, '"en"');
    expect(assetClassLabel('cash')).toBe('Cash');
  });

  it('honours a bare value too', () => {
    localStorage.setItem(PREF_LANG_KEY, 'en');
    expect(assetClassLabel('cash')).toBe('Cash');
  });
});
