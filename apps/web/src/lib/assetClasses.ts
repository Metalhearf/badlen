import type { AssetClass } from '@badlen/shared';

export const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  cash: 'Liquidités',
  bonds: 'Obligations',
  equities: 'Actions / ETF',
  crypto: 'Crypto',
  real_estate: 'Immobilier / Crowdlending',
  collectible: 'Objets & collections',
  other: 'Autre',
};

export const ASSET_CLASS_COLOR: Record<AssetClass, string> = {
  cash: 'var(--c-cash)',
  bonds: 'var(--c-bonds)',
  equities: 'var(--c-equities)',
  crypto: 'var(--c-crypto)',
  real_estate: 'var(--c-real-estate)',
  collectible: 'var(--c-collectible)',
  other: 'var(--c-other)',
};

// Colour per account category (used by the "Par type d'actif" grouping).
export const CATEGORY_COLOR: Record<string, string> = {
  investissement: 'var(--c-equities)',
  courant: 'var(--c-cash)',
  livret: 'var(--c-livret)',
  crypto: 'var(--c-crypto)',
  crowdlending: 'var(--c-bonds)',
  immobilier: 'var(--c-real-estate)',
  objets: 'var(--c-collectible)',
  // Its own hue, not --negative: this is a series in the allocation-drift chart,
  // and the loss colour sat a ΔE 2 from crypto under simulated colour blindness.
  passif: 'var(--c-liability)',
  autre: 'var(--c-other)',
};

// Rotating palette for per-asset segments (many items, distinct shades).
export const PALETTE = [
  'var(--c-equities)',
  'var(--c-cash)',
  'var(--c-livret)',
  'var(--c-crypto)',
  'var(--c-real-estate)',
  'var(--c-bonds)',
  '#8a6f5c',
  '#6f8a5c',
  '#8a5c6f',
  'var(--c-other)',
];

export const ACCOUNT_TYPE_LABEL: Record<string, string> = {
  checking: 'Compte courant',
  savings: 'Livret',
  cto: 'CTO',
  pea: 'PEA',
  av: 'Assurance-vie',
  crypto_wallet: 'Portefeuille crypto',
  crowdlending: 'Crowdlending',
  real_estate: 'Immobilier',
  loan: 'Prêt / passif',
  object: 'Objet / collection',
  other: 'Autre',
};
