/**
 * Domain enums shared between the API and the web app.
 * Kept framework-agnostic so both Prisma and the frontend can rely on the same source of truth.
 */

export const ACCOUNT_TYPES = [
  'checking', // current account
  'savings', // livret (savings account)
  'cto', // ordinary securities account (CTO)
  'pea', // PEA (equity savings plan)
  'av', // assurance-vie (life insurance)
  'crypto_wallet',
  'crowdlending',
  'real_estate', // property valued by its latest manual balance (an asset)
  'loan', // outstanding debt: its manual balance subtracts from net worth (a liability)
  'object', // physical/collectible asset (gold, watches, cards...), valued manually
  'other',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ASSET_KINDS = ['etf', 'fund', 'stock', 'crypto'] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

export const TRANSACTION_TYPES = [
  'debit',
  'credit',
  'buy',
  'sell',
  'dividend',
  'interest',
  'fee',
  'transfer',
] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

/** Buckets used for the allocation pie chart. */
export const ASSET_CLASSES = [
  'cash',
  'bonds',
  'equities',
  'crypto',
  'real_estate',
  'collectible',
  'other',
] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

/** Human-readable labels for asset classes (shared single source). */
export const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  cash: 'Les liquidités',
  bonds: 'Les obligations',
  equities: 'Les actions / ETF',
  crypto: 'La crypto',
  real_estate: "L'immobilier / crowdlending",
  collectible: 'Les objets & collections',
  other: 'La catégorie « autre »',
};

/** Default asset class for a whole account, used when it holds no line-item positions. */
// Accepts the raw string stored by Prisma; unknown values map to 'other'.
export function accountAssetClass(type: AccountType): AssetClass;
export function accountAssetClass(type: string): AssetClass;
export function accountAssetClass(type: string): AssetClass {
  switch (type) {
    case 'checking':
    case 'savings':
      return 'cash';
    case 'cto':
    case 'pea':
    case 'av':
      return 'equities';
    case 'crypto_wallet':
      return 'crypto';
    case 'crowdlending':
    case 'real_estate':
      return 'real_estate';
    case 'object':
      return 'collectible';
    case 'loan': // a debt has no asset class; it is excluded from the allocation
    case 'other':
      return 'other';
    default:
      return 'other';
  }
}

/** Account types whose balance is a debt: it subtracts from net worth instead of adding to it. */
export function isLiabilityAccount(type: string): boolean {
  return type === 'loan';
}

/** User-facing categories for the dashboard filter (grouping of account types). */
// Exhaustive over AccountType, but also indexable by the raw string Prisma stores.
export const ACCOUNT_CATEGORY: Record<AccountType, string> & Record<string, string> = {
  checking: 'courant',
  savings: 'livret',
  cto: 'investissement',
  pea: 'investissement',
  av: 'investissement',
  crypto_wallet: 'crypto',
  crowdlending: 'crowdlending',
  real_estate: 'immobilier',
  loan: 'passif',
  object: 'objets',
  other: 'autre',
};

export const CATEGORY_LABEL: Record<string, string> = {
  courant: 'Comptes courants',
  livret: 'Livrets',
  investissement: 'Actions & Fonds',
  crypto: 'Crypto',
  crowdlending: 'Crowdlending',
  immobilier: 'Immobilier',
  passif: 'Prêts / passifs',
  objets: 'Objets & collections',
  autre: 'Autre',
};

/** Asset class for an individual position, derived from the asset kind. */
// Accepts the raw string stored by Prisma; unknown values map to 'other'.
export function assetKindClass(kind: AssetKind): AssetClass;
export function assetKindClass(kind: string): AssetClass;
export function assetKindClass(kind: string): AssetClass {
  switch (kind) {
    case 'etf':
    case 'fund':
    case 'stock':
      return 'equities';
    case 'crypto':
      return 'crypto';
    default:
      return 'other';
  }
}
