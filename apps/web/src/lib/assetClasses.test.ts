import { describe, it, expect } from 'vitest';
import {
  ASSET_CLASS_LABEL,
  ASSET_CLASS_COLOR,
  CATEGORY_COLOR,
  PALETTE,
  ACCOUNT_TYPE_LABEL,
} from './assetClasses';

describe('ASSET_CLASS_LABEL', () => {
  it('maps each asset class to its French label', () => {
    expect(ASSET_CLASS_LABEL.cash).toBe('Liquidités');
    expect(ASSET_CLASS_LABEL.bonds).toBe('Obligations');
    expect(ASSET_CLASS_LABEL.equities).toBe('Actions / ETF');
    expect(ASSET_CLASS_LABEL.crypto).toBe('Crypto');
    expect(ASSET_CLASS_LABEL.real_estate).toBe('Immobilier / Crowdlending');
    expect(ASSET_CLASS_LABEL.other).toBe('Autre');
  });
});

describe('ASSET_CLASS_COLOR', () => {
  it('maps each asset class to a CSS variable', () => {
    expect(ASSET_CLASS_COLOR.cash).toBe('var(--c-cash)');
    expect(ASSET_CLASS_COLOR.crypto).toBe('var(--c-crypto)');
    expect(ASSET_CLASS_COLOR.real_estate).toBe('var(--c-real-estate)');
  });

  it('covers the same asset classes as the label map', () => {
    expect(Object.keys(ASSET_CLASS_COLOR).sort()).toEqual(Object.keys(ASSET_CLASS_LABEL).sort());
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
});

describe('PALETTE', () => {
  it('exposes ten distinct segment colours', () => {
    expect(PALETTE).toHaveLength(10);
    expect(new Set(PALETTE).size).toBe(PALETTE.length);
  });
});

describe('ACCOUNT_TYPE_LABEL', () => {
  it('maps account types to French labels', () => {
    expect(ACCOUNT_TYPE_LABEL.checking).toBe('Compte courant');
    expect(ACCOUNT_TYPE_LABEL.pea).toBe('PEA');
    expect(ACCOUNT_TYPE_LABEL.av).toBe('Assurance-vie');
    expect(ACCOUNT_TYPE_LABEL.loan).toBe('Prêt / passif');
  });
});
