import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { BtcService } from '../integrations/btc.service';
import { EthService } from '../integrations/eth.service';
import { PriceService } from '../integrations/price.service';
import { OpenFigiService } from '../integrations/openfigi.service';
import { EtfPriceService } from '../integrations/etf-price.service';
import { EtfCompositionService } from '../integrations/etf-composition.service';
import type { ChainBalanceResult } from '../integrations/chain.types';
import type {
  CreateAccountDto,
  PatchAccountDto,
  AddBalanceDto,
  AddHoldingDto,
  AddCryptoHoldingDto,
} from './dto';
import { utcToday, startOfUtcDay } from '../common/date-utc';
import { toJson, readConnectorMeta, type CryptoMeta } from '../common/json';
import { msg, msgWith } from '../common/errors';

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
    private readonly etfComposition: EtfCompositionService,
  ) {}

  async create(userId: string, dto: CreateAccountDto) {
    let connectorMeta: CryptoMeta | undefined;
    // A crypto wallet may be on-chain (chain + address, auto-synced) or manual (a
    // ticker holding priced via Yahoo). Only require both when either is provided.
    if (dto.type === 'crypto_wallet' && (dto.chain || dto.address)) {
      if (!dto.chain || !dto.address) {
        throw new BadRequestException(msg('account.cryptoNeedsAddress'));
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
        syncMode: connectorMeta ? 'connector' : 'manual',
        connectorMeta: connectorMeta ? toJson(connectorMeta) : undefined,
      },
    });

    if (connectorMeta) await this.sync(userId, account.id);
    return account;
  }

  async patch(userId: string, id: string, dto: PatchAccountDto) {
    await this.ownedAccount(userId, id);
    const { archived, openedAt, realEstateKind, address, details, linkedAccountId, ...rest } = dto;
    // The second identifier this route accepts, in the body rather than the path: the
    // property a loan finances. It is a plain column, not a foreign key, so nothing
    // downstream would have refused somebody else's account id; the loan would simply
    // have carried a reference into another reader's data forever. Empty string unlinks.
    if (linkedAccountId) await this.ownedAccount(userId, linkedAccountId);
    return this.prisma.account.update({
      where: { id },
      data: {
        ...rest,
        ...(linkedAccountId !== undefined ? { linkedAccountId: linkedAccountId || null } : {}),
        ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}),
        ...(openedAt !== undefined ? { openedAt: openedAt ? new Date(openedAt) : null } : {}),
        // Empty string clears the text field.
        ...(realEstateKind !== undefined ? { realEstateKind: realEstateKind || null } : {}),
        ...(address !== undefined ? { address: address || null } : {}),
        ...(details !== undefined ? { details: details as Prisma.InputJsonValue } : {}),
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
    const day = startOfUtcDay(date);
    return this.prisma.manualBalance.upsert({
      where: { accountId_date: { accountId: id, date: day } },
      create: { accountId: id, date: day, balance: dto.balance, currency: account.currency },
      update: { balance: dto.balance },
    });
  }

  /** Refresh a crypto wallet account: fetch on-chain balances, upsert assets/holdings/prices. */
  async sync(userId: string, id: string): Promise<{ synced: number }> {
    const account = await this.ownedAccount(userId, id);
    const meta = readConnectorMeta(account);
    if (account.type !== 'crypto_wallet' || !meta?.address) {
      throw new BadRequestException(msg('account.notSyncableWallet'));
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
    const today = utcToday();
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
        await this.upsertDailyPrice(asset.id, today, prices[bal.coingeckoId]!, 'EUR');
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
    const meta = readConnectorMeta(account);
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
    // TER is a property of the fund. Use the user value when given, otherwise try
    // to fetch the ongoing charge from Yahoo (best-effort, keyless).
    const ter =
      dto.ter ?? (asset.ticker ? await this.etfComposition.fetchExpenseRatio(asset.ticker) : null);
    if (ter != null) {
      await this.prisma.asset.update({ where: { id: asset.id }, data: { ter } });
    }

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

  /** Update a fund line's TER (asset-level), scoped to the owner. */
  async setHoldingTer(userId: string, holdingId: string, ter: number | null) {
    const holding = await this.prisma.holding.findFirst({
      where: { id: holdingId, account: { userId } },
      select: { assetId: true },
    });
    if (!holding) throw new NotFoundException(msg('holding.notFound'));
    await this.prisma.asset.update({ where: { id: holding.assetId }, data: { ter } });
    return { ok: true };
  }

  /** Add a crypto holding by ticker (any coin Yahoo prices as `<SYMBOL>-EUR`),
   * so users are not limited to the on-chain BTC/ETH address flow. */
  async addCryptoHolding(userId: string, id: string, dto: AddCryptoHoldingDto) {
    await this.ownedAccount(userId, id);
    const symbol = dto.symbol.trim().toUpperCase();
    const quote = await this.etfPrice.getQuote(`${symbol}-EUR`);
    if (!quote) {
      throw new BadRequestException(msgWith('asset.unknownCryptoTicker', symbol));
    }
    const asset = await this.upsertCryptoAsset(userId, symbol, symbol);
    const holding = await this.prisma.holding.create({
      data: {
        accountId: id,
        assetId: asset.id,
        quantity: String(dto.quantity),
        costBasis: dto.costBasis != null ? String(dto.costBasis) : null,
      },
    });
    await this.upsertDailyPrice(asset.id, utcToday(), quote.price, quote.currency);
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
      const today = utcToday();
      for (const h of holdings) {
        const id = h.asset.coingeckoId;
        if (h.asset.kind === 'crypto' && id && prices[id] !== undefined) {
          await this.upsertDailyPrice(h.asset.id, today, prices[id]!, 'EUR');
          refreshed++;
        }
      }
    }

    for (const h of holdings) {
      if (['etf', 'stock', 'fund'].includes(h.asset.kind) && h.asset.ticker) {
        if (await this.priceEtf(h.asset.id, h.asset.ticker)) refreshed++;
        // Backfill the fund's ongoing charge from Yahoo when we don't have one yet
        // (leaves any user-entered value untouched).
        if (h.asset.ter == null) {
          const ter = await this.etfComposition.fetchExpenseRatio(h.asset.ticker);
          if (ter != null)
            await this.prisma.asset.update({ where: { id: h.asset.id }, data: { ter } });
        }
      }
      // Crypto added by ticker (no CoinGecko id) is priced via Yahoo `<TICKER>-EUR`.
      if (h.asset.kind === 'crypto' && !h.asset.coingeckoId && h.asset.ticker) {
        if (await this.priceEtf(h.asset.id, `${h.asset.ticker}-EUR`)) refreshed++;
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
    const today = utcToday();
    await this.upsertDailyPrice(assetId, today, quote.price, quote.currency);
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
    if (!account) throw new NotFoundException(msg('account.notFound'));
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

  /** Store (or update) today's price for an asset in a given currency. */
  private async upsertDailyPrice(
    assetId: string,
    date: Date,
    price: number,
    currency: string,
  ): Promise<void> {
    await this.prisma.priceHistory.upsert({
      where: { assetId_date_currency: { assetId, date, currency } },
      create: { assetId, date, price, currency },
      update: { price },
    });
  }
}
