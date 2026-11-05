import { BadRequestException } from '@nestjs/common';
import { msgWith } from '../common/errors';

/** Normalised on-chain balance shapes returned by the chain adapters. */

type Chain = 'BTC' | 'ETH';

const ADDRESS: Record<Chain, RegExp> = {
  // Legacy (1...), P2SH (3...) and bech32 (bc1...) addresses.
  BTC: /^(bc1[a-z0-9]{6,90}|[13][a-km-zA-HJ-NP-Z1-9]{25,39})$/,
  ETH: /^0x[a-fA-F0-9]{40}$/,
};

/** Refuses an address this chain cannot have, before anything is written or asked. */
export function refuseMalformedAddress(chain: Chain, address: string): void {
  if (!ADDRESS[chain].test(address)) {
    throw new BadRequestException(
      msgWith(chain === 'BTC' ? 'chain.invalidBtcAddress' : 'chain.invalidEthAddress', address),
    );
  }
}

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
