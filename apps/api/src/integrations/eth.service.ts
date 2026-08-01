import { Injectable, BadRequestException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { fetchJson, firstOk } from './http';
import type { ChainBalanceResult, TokenBalance } from './chain.types';
import { msgWith } from '../common/errors';

interface RpcResponse {
  result?: string;
  error?: { message: string };
}

interface MoralisToken {
  symbol: string;
  name: string;
  balance: string; // raw integer string
  decimals: number;
  token_address: string;
  possible_spam?: boolean;
  native_token?: boolean;
}

const WEI_PER_ETH = new Decimal(10).pow(18);
const ETH_ADDRESS = /^0x[a-fA-F0-9]{40}$/;

/**
 * ETH balances. Native ETH always via keyless public RPC (with fallbacks).
 * ERC-20 tokens are added when a Moralis key is provided (single call for native + all tokens).
 */
@Injectable()
export class EthService {
  private readonly rpcs = [
    'https://ethereum-rpc.publicnode.com',
    'https://eth.llamarpc.com',
    'https://cloudflare-eth.com',
  ];

  async getBalance(
    address: string,
    opts: { moralisKey?: string } = {},
  ): Promise<ChainBalanceResult> {
    if (!ETH_ADDRESS.test(address)) {
      throw new BadRequestException(msgWith('chain.invalidEthAddress', address));
    }
    if (opts.moralisKey) {
      try {
        return await this.viaMoralis(address, opts.moralisKey);
      } catch {
        // Fall back to native-only if Moralis fails.
      }
    }
    return this.nativeOnly(address);
  }

  private async nativeOnly(address: string): Promise<ChainBalanceResult> {
    const { result, source } = await firstOk(
      'Ethereum RPC',
      this.rpcs.map((rpc) => async () => {
        const res = await fetchJson<RpcResponse>(rpc, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'eth_getBalance',
            params: [address, 'latest'],
            id: 1,
          }),
        });
        if (!res.result) throw new Error(res.error?.message ?? 'no result');
        return { result: res.result, source: rpc };
      }),
    );

    const quantity = new Decimal(BigInt(result).toString()).div(WEI_PER_ETH).toFixed(18);
    return {
      chain: 'ETH',
      address,
      source,
      balances: [{ symbol: 'ETH', name: 'Ethereum', coingeckoId: 'ethereum', quantity }],
    };
  }

  private async viaMoralis(address: string, key: string): Promise<ChainBalanceResult> {
    const data = await fetchJson<{ result: MoralisToken[] }>(
      `https://deep-index.moralis.io/api/v2.2/wallets/${address}/tokens?chain=eth`,
      { headers: { 'X-API-Key': key, accept: 'application/json' } },
    );

    const balances: TokenBalance[] = [];
    for (const t of data.result) {
      if (t.possible_spam) continue;
      const qty = new Decimal(t.balance).div(new Decimal(10).pow(t.decimals));
      if (qty.isZero()) continue;
      balances.push({
        symbol: t.symbol,
        name: t.name,
        quantity: qty.toFixed(Math.min(t.decimals, 18)),
        coingeckoId: t.native_token ? 'ethereum' : undefined,
        contract: t.native_token ? undefined : t.token_address,
      });
    }
    return { chain: 'ETH', address, source: 'moralis', balances };
  }
}
