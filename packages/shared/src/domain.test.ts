import { describe, it, expect } from 'vitest';
import {
  accountAssetClass,
  ACCOUNT_CATEGORY,
  ASSET_CLASSES,
  ASSET_CLASS_LABEL,
  isLiabilityAccount,
} from './domain.js';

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
    expect(ASSET_CLASS_LABEL.collectible).toBeTruthy();
  });
});
