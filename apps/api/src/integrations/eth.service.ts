import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Decimal } from 'decimal.js';
import { fetchJson, firstOk, SourceUnavailableError } from './http';
import { QUANTITY } from '../common/decimal-input';
import { refuseMalformedAddress, type ChainBalanceResult, type TokenBalance } from './chain.types';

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

/** The mainnet contract of a widely held token: the only one a line typed under that ticker becomes. */
export const KNOWN_TOKEN_CONTRACTS: Readonly<Record<string, string>> = {
  USDC: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  USDT: '0xdac17f958d2ee523a2206206994597c13d831ec7',
  DAI: '0x6b175474e89094c44da98b954eedeac495271d0f',
  WBTC: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599',
  WETH: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
  LINK: '0x514910771af9ca656af840dff83e8264ecf986ca',
  UNI: '0x1f9840a85d5af5bf1d1762f925bdaddc4201f984',
};

const WEI_PER_ETH = new Decimal(10).pow(18);
const MORALIS = 'Moralis';
const MORALIS_MAX_PAGES = 20;

/**
 * ETH balances. Native ETH via keyless public RPC (with fallbacks) when there is no key;
 * with a Moralis key, its pages answer native + all tokens, and a Moralis failure is an
 * outage: an answer without the tokens would read as the address no longer holding them.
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
    refuseMalformedAddress('ETH', address);
    if (opts.moralisKey) return this.viaMoralis(address, opts.moralisKey);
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
        // A non-hex result is read here, so the next endpoint is asked.
        if (typeof res.result !== 'string' || !/^0x[0-9a-f]+$/i.test(res.result)) {
          throw new Error(res.error?.message ?? 'no result');
        }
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
    const tokens: MoralisToken[] = [];
    let cursor = '';
    for (let page = 1; ; page++) {
      const data = await fetchJson<{ result: MoralisToken[]; cursor?: string | null }>(
        `https://deep-index.moralis.io/api/v2.2/wallets/${address}/tokens?chain=eth` +
          (cursor && `&cursor=${encodeURIComponent(cursor)}`),
        {
          headers: { 'X-API-Key': key, accept: 'application/json' },
          source: MORALIS,
          // Moralis counts quota per key: one reader's refused key says nothing about another's.
          refusalScope: createHash('sha256').update(key).digest('hex'),
        },
      );
      if (!Array.isArray(data.result)) {
        throw new SourceUnavailableError(MORALIS, 'malformed', 'no token list');
      }
      tokens.push(...data.result);
      if (!data.cursor) break;
      // Only the whole list may drop a line, so a list cut short is an outage.
      if (page === MORALIS_MAX_PAGES) {
        throw new SourceUnavailableError(MORALIS, 'malformed', `over ${page} pages of tokens`);
      }
      cursor = String(data.cursor);
    }

    const balances: TokenBalance[] = [];
    try {
      for (const t of tokens) {
        if (t.possible_spam) continue;
        const qty = new Decimal(t.balance).div(new Decimal(10).pow(t.decimals));
        if (qty.isZero()) continue;
        if (qty.isNegative()) throw new Error(`token ${t.symbol} with a negative balance`);
        if (!t.native_token && !/^0x[0-9a-fA-F]{40}$/.test(t.token_address)) {
          throw new Error(`token ${t.symbol} without a contract address`);
        }
        const quantity = qty.toFixed(Math.min(t.decimals, 18));
        // An airdrop of more units than the column holds would fail every sync of the wallet.
        if (!QUANTITY.pattern.test(quantity)) continue;
        balances.push({
          symbol: t.symbol,
          name: t.name,
          quantity,
          coingeckoId: t.native_token ? 'ethereum' : undefined,
          contract: t.native_token ? undefined : t.token_address.toLowerCase(),
        });
      }
    } catch (err) {
      throw new SourceUnavailableError(MORALIS, 'malformed', String(err));
    }
    return { chain: 'ETH', address, source: 'moralis', balances };
  }
}
