import type { AssetClass } from '@badlen/shared';

/** One row of GET /accounts, as the accounts table and the add forms read it. */
export interface AccountRow {
  id: string;
  name: string;
  type: string;
  institution: string | null;
  assetClass: AssetClass;
  valueEur: string;
  gainAbs: string | null;
  gainPct: number | null;
  costBasis: string | null;
  archived: boolean;
  openedAt: string | null;
  realEstateKind: string | null;
  areaSqm: number | null;
  address: string | null;
  builtYear: number | null;
  /** Oldest price date this account's value rests on (YYYY-MM-DD), null when it
   * holds no priced line. The value shown is only as fresh as this date. */
  priceAsOf: string | null;
  /** The same oldest date per asset kind (`etf`, `fund`, `stock`, `crypto`), so
   * each kind can be held to its own cadence rather than one threshold for all. */
  priceAsOfByKind?: Record<string, string>;
  /** Day the manual balance behind this account's value was stated (YYYY-MM-DD),
   * null when the account carries none. The figure is exactly that old, and no
   * source will ever refresh it. */
  balanceAsOf: string | null;
  /** Lines with no known price: they weigh zero in `valueEur`, which therefore
   * understates the account by an unknown amount. */
  unpricedHoldings: number;
  /** Lines valued from a known price. */
  pricedHoldings: number;
  /** Currencies, other than the euro, that some of the unpriced lines are quoted
   * in. Those lines have a stored price nothing here can convert. */
  foreignCurrency?: string[];
}
