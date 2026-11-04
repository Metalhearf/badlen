import type { AssetClass } from '@badlen/shared';

/** One row of GET /accounts, as the accounts table and the add forms read it. */
export interface AccountRow {
  id: string;
  name: string;
  type: string;
  institution: string | null;
  /**
   * What the reader stated the account is denominated in; not the currency of `valueEur`,
   * since every total is in euros and nothing converts.
   */
  currency: string;
  iban: string | null;
  bic: string | null;
  assetClass: AssetClass;
  valueEur: string;
  gainAbs: string | null;
  gainPct: number | null;
  costBasis: string | null;
  archived: boolean;
  /** The day it was closed, which the timeline dates the closure on. */
  archivedAt?: string | null;
  openedAt: string | null;
  realEstateKind: string | null;
  areaSqm: number | null;
  address: string | null;
  builtYear: number | null;
  /** The chain a wallet's address is read off, null on any other account. */
  chain?: 'BTC' | 'ETH' | null;
  /** Oldest price date this account's value rests on (YYYY-MM-DD), null with no priced line. */
  priceAsOf: string | null;
  /** The same per asset kind, so each kind keeps its own cadence. */
  priceAsOfByKind?: Record<string, string>;
  /** Day the manual balance behind the value was stated; no source will refresh it. */
  balanceAsOf: string | null;
  /**
   * The cash beside the lines, already inside `valueEur` (`hasCashPocket`). `"0.00"` when
   * empty, null on an account with no pocket, where a balance is the whole account.
   */
  cashEur?: string | null;
  /**
   * What the reader says they have paid into this envelope, and when; absent on a type
   * with no payment ceiling (`contributionCapEur`). Never derived from `valueEur`.
   */
  contributionsEur?: string | null;
  contributionsStatedAt?: string | null;
  /** Which regulated product this passbook is, for its ceiling (`savingsCapEur`); null until said. */
  savingsProduct?: string | null;
  /**
   * The reader's tax rates for this account's gains, each null for "the ordinary case",
   * never zero. `taxRatesFor` in `@badlen/shared` applies them, for this screen and the
   * advice engine alike.
   */
  taxSocialPct?: string | null;
  taxIncomePct?: string | null;
  taxMaturedIncomePct?: string | null;
  /** Lines with no known price: they weigh zero, so `valueEur` understates the account. */
  unpricedHoldings: number;
  /** Lines valued from a known price. */
  pricedHoldings: number;
  /** Non-euro currencies some unpriced lines are quoted in; nothing converts them. */
  foreignCurrency?: string[];
}

/**
 * The form that adds a line, by account type; its keys are the types that hold lines.
 * Values are the French segments of /ajouter/:kind.
 */
export const LINE_FORM: Record<string, string> = {
  pea: 'titres',
  av: 'titres',
  cto: 'titres',
  crypto_wallet: 'crypto',
};

/**
 * Whether this account's value normally comes from its lines rather than a stated balance
 * (the valuation adds both when both exist).
 */
export function holdsLines(type: string): boolean {
  return type in LINE_FORM;
}
