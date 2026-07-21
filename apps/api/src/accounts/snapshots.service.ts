import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';
import { PriceService } from '../integrations/price.service';
import { EtfPriceService } from '../integrations/etf-price.service';
import { ValuationService } from './valuation.service';

// CoinGecko id -> Binance EUR symbol, for long price history (back to ~2019).
const BINANCE_EUR: Record<string, string> = {
  bitcoin: 'BTCEUR',
  ethereum: 'ETHEUR',
  litecoin: 'LTCEUR',
  solana: 'SOLEUR',
};

/** Records a daily net-worth point per user, powering the evolution charts. */
@Injectable()
export class SnapshotsService {
  private readonly logger = new Logger(SnapshotsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly valuation: ValuationService,
    private readonly price: PriceService,
    private readonly etfPrice: EtfPriceService,
  ) {}

  async runForUser(userId: string): Promise<void> {
    const v = await this.valuation.computeForUser(userId);
    const date = this.utcToday();
    const breakdown = {
      allocation: v.allocation,
      accounts: v.accounts,
    } as unknown as Prisma.InputJsonValue;
    await this.prisma.netWorthSnapshot.upsert({
      where: { userId_date: { userId, date } },
      create: {
        userId,
        date,
        gross: v.netWorth.gross,
        liabilities: v.netWorth.liabilities,
        net: v.netWorth.net,
        breakdown,
      },
      update: {
        gross: v.netWorth.gross,
        liabilities: v.netWorth.liabilities,
        net: v.netWorth.net,
        breakdown,
      },
    });
  }

  @Cron(CronExpression.EVERY_DAY_AT_2AM)
  async runForAll(): Promise<void> {
    const users = await this.prisma.user.findMany({ select: { id: true } });
    for (const u of users) {
      try {
        await this.backfillForUser(u.id);
        await this.runForUser(u.id);
      } catch (err) {
        this.logger.error(`Snapshot failed for user ${u.id}`, err as Error);
      }
    }
  }

  /**
   * Reconstruct historical net worth so the chart reaches back to the oldest price data.
   * Backfills daily price history for held crypto/ETF assets, then values *current* holdings
   * at each past date (an approximation: it assumes today's quantities were held throughout).
   * Real snapshots already recorded are never overwritten.
   */
  async backfillForUser(userId: string): Promise<{ points: number }> {
    const assets = await this.prisma.asset.findMany({
      where: { userId, holdings: { some: {} } },
    });
    for (const asset of assets) {
      try {
        if (asset.kind === 'crypto' && asset.coingeckoId) {
          // Prefer Binance long history (EUR pairs, back to ~2019); fall back to CoinGecko 365d.
          const binance = BINANCE_EUR[asset.coingeckoId];
          let hist = binance ? await this.price.getBinanceDailyEur(binance) : [];
          if (hist.length === 0) hist = await this.price.getMarketChartEur(asset.coingeckoId, 365);
          await this.storePrices(asset.id, hist);
        } else if (['etf', 'stock', 'fund'].includes(asset.kind) && asset.ticker) {
          // 'max' reaches back to the fund's inception.
          const hist = await this.etfPrice.getHistory(asset.ticker, 'max');
          await this.storePrices(
            asset.id,
            hist.map((h) => ({ date: h.date, price: h.close })),
          );
        }
      } catch (err) {
        this.logger.warn(`Backfill prices failed for asset ${asset.id}: ${(err as Error).message}`);
      }
    }
    return this.reconstruct(userId);
  }

  private async storePrices(assetId: string, points: Array<{ date: string; price: number }>) {
    if (points.length === 0) return;
    await this.prisma.priceHistory.createMany({
      data: points.map((p) => ({
        assetId,
        date: new Date(`${p.date}T00:00:00.000Z`),
        price: p.price,
        currency: 'EUR',
      })),
      skipDuplicates: true, // keep any existing (e.g. today's synced) price
    });
  }

  /** Value current holdings + manual balances at every date we have prices for. */
  private async reconstruct(userId: string): Promise<{ points: number }> {
    const holdings = await this.prisma.holding.findMany({
      where: { account: { userId } },
      select: { assetId: true, quantity: true },
    });
    const balances = await this.prisma.manualBalance.findMany({
      where: { account: { userId } },
      orderBy: { date: 'asc' },
      select: { accountId: true, date: true, balance: true },
    });
    const prices = await this.prisma.priceHistory.findMany({
      where: { asset: { userId }, currency: 'EUR' },
      orderBy: { date: 'asc' },
      select: { assetId: true, date: true, price: true },
    });
    if (prices.length === 0) return { points: 0 };

    // assetId -> ascending [time, price]
    const priceSeries = new Map<string, Array<[number, Decimal]>>();
    for (const p of prices) {
      const arr = priceSeries.get(p.assetId) ?? [];
      arr.push([p.date.getTime(), new Decimal(p.price.toString())]);
      priceSeries.set(p.assetId, arr);
    }
    // accountId -> ascending [time, balance]
    const balSeries = new Map<string, Array<[number, Decimal]>>();
    for (const b of balances) {
      const arr = balSeries.get(b.accountId) ?? [];
      arr.push([b.date.getTime(), new Decimal(b.balance.toString())]);
      balSeries.set(b.accountId, arr);
    }

    const dates = [...new Set(prices.map((p) => p.date.getTime()))].sort((a, b) => a - b);

    // Don't overwrite real snapshots; refresh previously-reconstructed ones.
    await this.prisma.netWorthSnapshot.deleteMany({
      where: { userId, breakdown: { path: ['reconstructed'], equals: true } },
    });
    const existing = await this.prisma.netWorthSnapshot.findMany({
      where: { userId },
      select: { date: true },
    });
    const existingTimes = new Set(existing.map((s) => s.date.getTime()));

    const rows: Prisma.NetWorthSnapshotCreateManyInput[] = [];
    for (const t of dates) {
      if (existingTimes.has(t)) continue;
      let net = new Decimal(0);
      for (const h of holdings) {
        const price = lastAtOrBefore(priceSeries.get(h.assetId), t);
        if (price) net = net.plus(new Decimal(h.quantity.toString()).mul(price));
      }
      for (const [, series] of balSeries) {
        const bal = lastAtOrBefore(series, t);
        if (bal) net = net.plus(bal);
      }
      if (net.lte(0)) continue;
      rows.push({
        userId,
        date: new Date(t),
        gross: net.toFixed(2),
        liabilities: '0',
        net: net.toFixed(2),
        breakdown: { reconstructed: true } as unknown as Prisma.InputJsonValue,
      });
    }
    if (rows.length > 0) {
      await this.prisma.netWorthSnapshot.createMany({ data: rows, skipDuplicates: true });
    }
    return { points: rows.length };
  }

  private utcToday(): Date {
    const d = new Date();
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }
}

/** Last value in an ascending [time, value] series at or before `t`. */
function lastAtOrBefore(series: Array<[number, Decimal]> | undefined, t: number): Decimal | null {
  if (!series) return null;
  let result: Decimal | null = null;
  for (const [time, value] of series) {
    if (time <= t) result = value;
    else break;
  }
  return result;
}
