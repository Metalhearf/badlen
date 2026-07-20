import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { BtcService } from '../integrations/btc.service';
import { EthService } from '../integrations/eth.service';
import { PriceService } from '../integrations/price.service';
import type { ChainBalanceResult } from '../integrations/chain.types';

export interface PreviewItem {
  chain: 'BTC' | 'ETH';
  address: string;
  symbol: string;
  name: string;
  quantity: string;
  contract?: string;
  priceEur: number | null;
  valueEur: string | null;
}

export interface PreviewResult {
  items: PreviewItem[];
  totalEur: string;
  sources: Array<{ chain: string; address: string; source: string }>;
}

/** Live valuation of BTC/ETH addresses. No persistence: powers the "preview" before saving. */
@Injectable()
export class CryptoWalletsService {
  constructor(
    private readonly btc: BtcService,
    private readonly eth: EthService,
    private readonly price: PriceService,
    private readonly prisma: PrismaService,
    private readonly secrets: SecretCryptoService,
  ) {}

  async preview(userId: string, input: { btc?: string[]; eth?: string[] }): Promise<PreviewResult> {
    const moralisKey = await this.userKey(userId, 'moralis');

    const results: ChainBalanceResult[] = [];
    for (const addr of input.btc ?? []) results.push(await this.btc.getBalance(addr));
    for (const addr of input.eth ?? [])
      results.push(await this.eth.getBalance(addr, { moralisKey }));

    const ids = results
      .flatMap((r) => r.balances)
      .map((b) => b.coingeckoId)
      .filter((id): id is string => Boolean(id));
    const prices = await this.price.getCryptoPricesEur(ids);

    const items: PreviewItem[] = results.flatMap((r) =>
      r.balances.map((b) => {
        const priceEur = b.coingeckoId ? (prices[b.coingeckoId] ?? null) : null;
        const valueEur =
          priceEur !== null ? new Decimal(b.quantity).mul(priceEur).toFixed(2) : null;
        return {
          chain: r.chain,
          address: r.address,
          symbol: b.symbol,
          name: b.name,
          quantity: b.quantity,
          contract: b.contract,
          priceEur,
          valueEur,
        };
      }),
    );

    const totalEur = items
      .reduce((sum, i) => (i.valueEur ? sum.plus(i.valueEur) : sum), new Decimal(0))
      .toFixed(2);

    return {
      items,
      totalEur,
      sources: results.map((r) => ({ chain: r.chain, address: r.address, source: r.source })),
    };
  }

  private async userKey(userId: string, provider: string): Promise<string | undefined> {
    const cred = await this.prisma.credential.findFirst({ where: { userId, provider } });
    if (!cred) return undefined;
    return this.secrets.decrypt({
      ciphertext: cred.ciphertext,
      iv: cred.iv,
      authTag: cred.authTag,
    });
  }
}
