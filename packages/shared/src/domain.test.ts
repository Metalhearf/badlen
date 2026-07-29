import { describe, it, expect } from 'vitest';
import {
  accountAssetClass,
  accountTypeLabel,
  ACCOUNT_CATEGORY,
  ASSET_CLASSES,
  assetClassLabel,
  assetClassPhrase,
  categoryLabel,
  isLiabilityAccount,
} from './domain.js';
import { LOCALES } from './locale.js';

describe('object (collectible) account type', () => {
  it('maps to the collectible asset class', () => {
    expect(accountAssetClass('object')).toBe('collectible');
  });

  it('is grouped under the objets category, not a liability', () => {
    expect(ACCOUNT_CATEGORY.object).toBe('objets');
    expect(isLiabilityAccount('object')).toBe(false);
  });

  it('collectible is a known asset class with a label', () => {
    expect(ASSET_CLASSES).toContain('collectible');
    expect(assetClassLabel('collectible')).toBeTruthy();
  });
});

describe('labels', () => {
  it('translates asset classes, list form and sentence form', () => {
    expect(assetClassLabel('cash', 'fr')).toBe('Liquidités');
    expect(assetClassLabel('cash', 'en')).toBe('Cash');
    // The sentence form carries the French article, which English does not want.
    expect(assetClassPhrase('cash', 'fr')).toBe('Les liquidités');
    expect(assetClassPhrase('cash', 'en')).toBe('Cash');
  });

  it('defaults to French and falls back to the raw key', () => {
    expect(assetClassLabel('cash')).toBe('Liquidités');
    expect(assetClassLabel('nonsense')).toBe('nonsense');
    expect(categoryLabel('nonsense')).toBe('nonsense');
    expect(accountTypeLabel('nonsense')).toBe('nonsense');
  });

  it('covers every asset class, category and account type in every locale', () => {
    for (const locale of LOCALES) {
      for (const c of ASSET_CLASSES) {
        expect(assetClassLabel(c, locale), `${c}/${locale}`).not.toBe(c);
        expect(assetClassPhrase(c, locale), `${c}/${locale}`).not.toBe(c);
      }
      for (const type of Object.keys(ACCOUNT_CATEGORY)) {
        expect(accountTypeLabel(type, locale), `${type}/${locale}`).not.toBe(type);
        const category = ACCOUNT_CATEGORY[type]!;
        expect(categoryLabel(category, locale), `${category}/${locale}`).not.toBe(category);
      }
    }
  });
});
