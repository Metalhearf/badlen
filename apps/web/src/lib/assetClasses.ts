import type { AssetClass } from '@badlen/shared';

export const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  cash: 'Liquidités',
  bonds: 'Obligations',
  equities: 'Actions / ETF',
  crypto: 'Crypto',
  real_estate: 'Immobilier / Crowdlending',
  other: 'Autre',
};

export const ASSET_CLASS_COLOR: Record<AssetClass, string> = {
  cash: 'var(--c-cash)',
  bonds: 'var(--c-bonds)',
  equities: 'var(--c-equities)',
  crypto: 'var(--c-crypto)',
  real_estate: 'var(--c-real-estate)',
  other: 'var(--c-other)',
};

export const ACCOUNT_TYPE_LABEL: Record<string, string> = {
  checking: 'Compte courant',
  savings: 'Livret',
  cto: 'CTO',
  pea: 'PEA',
  av: 'Assurance-vie',
  crypto_wallet: 'Portefeuille crypto',
  crowdlending: 'Crowdlending',
  other: 'Autre',
};
