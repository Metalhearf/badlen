/** Normalised on-chain balance shapes returned by the chain adapters. */

export type Chain = 'BTC' | 'ETH';

export interface TokenBalance {
  symbol: string;
  name: string;
  /** CoinGecko id for pricing, when known (native coins always; ERC-20 best-effort). */
  coingeckoId?: string;
  /** Decimal string in whole units (e.g. "0.09668000" BTC). */
  quantity: string;
  /** ERC-20 contract address, when applicable. */
  contract?: string;
}

export interface ChainBalanceResult {
  chain: Chain;
  address: string;
  balances: TokenBalance[];
  /** Which provider answered, for traceability. */
  source: string;
}
