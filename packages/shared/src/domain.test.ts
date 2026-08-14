import { describe, it, expect } from 'vitest';
import {
  categoryRecordsDatedFlows,
  recordsDatedFlows,
  accountAssetClass,
  accountTypeLabel,
  ACCOUNT_CATEGORY,
  ASSET_CLASSES,
  assetClassLabel,
  assetClassPhrase,
  categoryLabel,
  hasCashPocket,
  isLiabilityAccount,
  ACCOUNT_TYPES,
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

describe('the cash pocket of an envelope', () => {
  it('is expected on the two securities envelopes and on a wallet', () => {
    expect(hasCashPocket('pea')).toBe(true);
    expect(hasCashPocket('cto')).toBe(true);
    expect(hasCashPocket('crypto_wallet')).toBe(true);
  });

  it('is not expected on an assurance-vie, whose euro fund is a support and not cash', () => {
    expect(hasCashPocket('av')).toBe(false);
  });

  it('is not expected wherever the stated balance is already the whole account', () => {
    // The distinction the pocket exists for: on these types a stated balance IS the
    // account, and naming it "cash beside the lines" would be a lie about every one of
    // them. `other` is out for the reason it is out of every derived list here.
    for (const type of ['checking', 'savings', 'crowdlending', 'real_estate', 'object', 'other']) {
      expect(hasCashPocket(type), type).toBe(false);
    }
  });

  it('is never expected on a debt', () => {
    for (const type of ACCOUNT_TYPES.filter(isLiabilityAccount)) {
      expect(hasCashPocket(type), type).toBe(false);
    }
  });

  it('answers for every declared type, and for nothing outside the list', () => {
    // The list is named type by type rather than derived, so this is what keeps a type
    // added to ACCOUNT_TYPES from silently acquiring or missing a pocket: every declared
    // value is answered here, and the three that are in are exactly these three.
    expect(ACCOUNT_TYPES.filter(hasCashPocket)).toEqual(['cto', 'pea', 'crypto_wallet']);
    expect(hasCashPocket('not_a_type')).toBe(false);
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

/**
 * Which scopes can be asked for a return, and which cannot.
 *
 * The predicate decides whether a screen may divide a rise by anything at all. Getting
 * it wrong in one direction hides a real performance; in the other it prints a passbook's
 * savings as a market gain, which is the defect it exists for. So the answer is pinned
 * account type by account type and category by category, and the tests name the eleven
 * and the nine rather than looping over the list they are derived from.
 */
describe('the scopes whose money in and out is dated', () => {
  it('answers yes for the four types a dated lot can live on', () => {
    for (const type of ['pea', 'av', 'cto', 'crypto_wallet']) {
      expect(recordsDatedFlows(type), type).toBe(true);
    }
  });

  it('answers no for the seven that carry a balance somebody typed', () => {
    for (const type of [
      'checking',
      'savings',
      'crowdlending',
      'real_estate',
      'loan',
      'object',
      'other',
    ]) {
      expect(recordsDatedFlows(type), type).toBe(false);
    }
    // Covers every type the app files, so a twelfth added to ACCOUNT_CATEGORY without a
    // line here reddens this rather than quietly joining one of the two families.
    expect(Object.keys(ACCOUNT_CATEGORY)).toHaveLength(11);
  });

  it('answers no to a type nobody has ever mapped', () => {
    expect(recordsDatedFlows('nonsense')).toBe(false);
    expect(categoryRecordsDatedFlows('nonsense')).toBe(false);
  });

  it('answers for a category only when every account filed in it answers yes', () => {
    // investissement is pea, av and cto: three yeses, so the category is one.
    expect(categoryRecordsDatedFlows('investissement')).toBe(true);
    expect(categoryRecordsDatedFlows('crypto')).toBe(true);
    for (const key of ['courant', 'livret', 'crowdlending', 'immobilier', 'passif', 'objets']) {
      expect(categoryRecordsDatedFlows(key), key).toBe(false);
    }
  });
});
