import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { BtcService } from '../integrations/btc.service';
import { EthService } from '../integrations/eth.service';
import { PriceService } from '../integrations/price.service';
import { OpenFigiService } from '../integrations/openfigi.service';
import { EtfPriceService } from '../integrations/etf-price.service';
import type { ChainBalanceResult } from '../integrations/chain.types';
import type { CreateAccountDto, PatchAccountDto, AddBalanceDto, AddHoldingDto } from './dto';

interface CryptoMeta {
  chain: 'BTC' | 'ETH';
  address: string;
}

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly secrets: SecretCryptoService,
    private readonly btc: BtcService,
    private readonly eth: EthService,
    private readonly price: PriceService,
    private readonly openFigi: OpenFigiService,
    private readonly etfPrice: EtfPriceService,
  ) {}

  async create(userId: string, dto: CreateAccountDto) {
    let connectorMeta: CryptoMeta | undefined;
    if (dto.type === 'crypto_wallet') {
      if (!dto.chain || !dto.address) {
        throw new BadRequestException('Un compte crypto nécessite une chaîne et une adresse');
      }
      connectorMeta = { chain: dto.chain, address: dto.address.trim() };
    }

    const account = await this.prisma.account.create({
      data: {
        userId,
        name: dto.name,
        type: dto.type,
        institution: dto.institution,
        currency: dto.currency ?? 'EUR',
        syncMode: dto.type === 'crypto_wallet' ? 'connector' : 'manual',
        connectorMeta: connectorMeta
          ? (connectorMeta as unknown as Prisma.InputJsonValue)
          : undefined,
      },
    });

    if (connectorMeta) await this.sync(userId, account.id);
    return account;
  }

  async patch(userId: string, id: string, dto: PatchAccountDto) {
    await this.ownedAccount(userId, id);
    const { archived, ...rest } = dto;
    return this.prisma.account.update({
      where: { id },
      data: {
        ...rest,
        ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}),
      },
    });
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.ownedAccount(userId, id);
    await this.prisma.account.delete({ where: { id } });
  }

  async addBalance(userId: string, id: string, dto: AddBalanceDto) {
    const account = await this.ownedAccount(userId, id);
    const date = dto.date ? new Date(dto.date) : new Date();
    const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    return this.prisma.manualBalance.upsert({
      where: { accountId_date: { accountId: id, date: day } },
      create: { accountId: id, date: day, balance: dto.balance, currency: account.currency },
      update: { balance: dto.balance },
    });
  }

  /** Refresh a crypto wallet account: fetch on-chain balances, upsert assets/holdings/prices. */
  async sync(userId: string, id: string): Promise<{ synced: number }> {
    const account = await this.ownedAccount(userId, id);
    const meta = account.connectorMeta as unknown as CryptoMeta | null;
    if (account.type !== 'crypto_wallet' || !meta?.address) {
      throw new BadRequestException("Ce compte n'est pas un portefeuille crypto synchronisable");
    }

    let result: ChainBalanceResult;
    if (meta.chain === 'BTC') {
      result = await this.btc.getBalance(meta.address);
    } else {
      const moralisKey = await this.userKey(userId, 'moralis');
      result = await this.eth.getBalance(meta.address, { moralisKey });
    }

    const priceIds = result.balances.map((b) => b.coingeckoId).filter((x): x is string => !!x);
    const prices = await this.price.getCryptoPricesEur(priceIds);
    const today = this.utcToday();
    const keptAssetIds: string[] = [];

    for (const bal of result.balances) {
      const asset = await this.upsertCryptoAsset(userId, bal.symbol, bal.name, bal.coingeckoId);
      keptAssetIds.push(asset.id);

      const existingHolding = await this.prisma.holding.findFirst({
        where: { accountId: id, assetId: asset.id },
        select: { id: true },
      });
      if (existingHolding) {
        await this.prisma.holding.update({
          where: { id: existingHolding.id },
          data: { quantity: bal.quantity },
        });
      } else {
        await this.prisma.holding.create({
          data: { accountId: id, assetId: asset.id, quantity: bal.quantity },
        });
      }

      if (bal.coingeckoId && prices[bal.coingeckoId] !== undefined) {
        await this.prisma.priceHistory.upsert({
          where: {
            assetId_date_currency: { assetId: asset.id, date: today, currency: 'EUR' },
          },
          create: {
            assetId: asset.id,
            date: today,
            price: prices[bal.coingeckoId]!,
            currency: 'EUR',
          },
          update: { price: prices[bal.coingeckoId]! },
        });
      }
    }

    // Drop holdings for assets no longer held on this account.
    await this.prisma.holding.deleteMany({
      where: { accountId: id, assetId: { notIn: keptAssetIds.length ? keptAssetIds : ['none'] } },
    });

    return { synced: result.balances.length };
  }

  /**
   * Dispatch a refresh: on-chain wallets (with a stored address) re-sync from the chain;
   * every other account (exchange crypto, PEA/CTO/AV) just re-prices its manual holdings.
   */
  async refresh(userId: string, id: string): Promise<{ refreshed: number }> {
    const account = await this.ownedAccount(userId, id);
    const meta = account.connectorMeta as unknown as CryptoMeta | null;
    if (account.type === 'crypto_wallet' && meta?.address) {
      const r = await this.sync(userId, id);
      return { refreshed: r.synced };
    }
    return this.refreshHoldingPrices(id);
  }

  /** Add an ETF/stock line to an investment account, resolving its price by ISIN. */
  async addHolding(userId: string, id: string, dto: AddHoldingDto) {
    await this.ownedAccount(userId, id);
    const asset = await this.resolveEtfAsset(userId, dto.isin);

    const holding = await this.prisma.holding.create({
      data: {
        accountId: id,
        assetId: asset.id,
        quantity: dto.quantity,
        costBasis: dto.costBasis ?? null,
        feesTotal: dto.feesTotal ?? null,
      },
    });
    await this.priceEtf(asset.id, asset.ticker);
    return holding;
  }

  private async refreshHoldingPrices(accountId: string): Promise<{ refreshed: number }> {
    const holdings = await this.prisma.holding.findMany({
      where: { accountId },
      include: { asset: true },
    });
    let refreshed = 0;

    // Crypto holdings (e.g. held on an exchange) are priced in one CoinGecko call.
    const cryptoIds = holdings
      .filter((h) => h.asset.kind === 'crypto' && h.asset.coingeckoId)
      .map((h) => h.asset.coingeckoId!);
    if (cryptoIds.length > 0) {
      const prices = await this.price.getCryptoPricesEur(cryptoIds);
      const today = this.utcToday();
      for (const h of holdings) {
        const id = h.asset.coingeckoId;
        if (h.asset.kind === 'crypto' && id && prices[id] !== undefined) {
          await this.prisma.priceHistory.upsert({
            where: { assetId_date_currency: { assetId: h.asset.id, date: today, currency: 'EUR' } },
            create: { assetId: h.asset.id, date: today, price: prices[id]!, currency: 'EUR' },
            update: { price: prices[id]! },
          });
          refreshed++;
        }
      }
    }

    for (const h of holdings) {
      if (['etf', 'stock', 'fund'].includes(h.asset.kind) && h.asset.ticker) {
        if (await this.priceEtf(h.asset.id, h.asset.ticker)) refreshed++;
      }
    }
    return { refreshed };
  }

  private async resolveEtfAsset(userId: string, isin: string) {
    const clean = isin.trim().toUpperCase();
    const existing = await this.prisma.asset.findFirst({ where: { userId, isin: clean } });
    if (existing) return existing;
    const resolved = await this.openFigi.resolveIsin(clean);
    return this.prisma.asset.create({
      data: {
        userId,
        kind: 'etf',
        isin: clean,
        ticker: resolved.yahooSymbol,
        name: resolved.name,
        currency: 'EUR',
      },
    });
  }

  /** Fetch and store today's price for an ETF asset. Returns true on success. */
  private async priceEtf(assetId: string, yahooSymbol: string | null): Promise<boolean> {
    if (!yahooSymbol) return false;
    const quote = await this.etfPrice.getQuote(yahooSymbol);
    if (!quote) return false;
    const today = this.utcToday();
    await this.prisma.priceHistory.upsert({
      where: { assetId_date_currency: { assetId, date: today, currency: quote.currency } },
      create: { assetId, date: today, price: quote.price, currency: quote.currency },
      update: { price: quote.price },
    });
    return true;
  }

  private async upsertCryptoAsset(
    userId: string,
    symbol: string,
    name: string,
    coingeckoId?: string,
  ) {
    const existing = await this.prisma.asset.findFirst({
      where: coingeckoId ? { userId, coingeckoId } : { userId, kind: 'crypto', ticker: symbol },
    });
    if (existing) return existing;
    return this.prisma.asset.create({
      data: { userId, kind: 'crypto', ticker: symbol, name, coingeckoId, currency: 'EUR' },
    });
  }

  private async ownedAccount(userId: string, id: string) {
    const account = await this.prisma.account.findFirst({ where: { id, userId } });
    if (!account) throw new NotFoundException('Compte introuvable');
    return account;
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

  private utcToday(): Date {
    const d = new Date();
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }
}
