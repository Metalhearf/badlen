import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '../generated/prisma/client';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';
import { PriceService } from '../integrations/price.service';
import { SourceUnavailableError } from '../integrations/http';
import { EtfPriceService } from '../integrations/etf-price.service';
import { ACCOUNT_CATEGORY, isLiabilityAccount } from '@badlen/shared';
import { ValuationService } from './valuation.service';
import { startOfUtcDay, utcToday } from '../common/date-utc';
import { toJson } from '../common/json';
import { VALUATION_CURRENCY } from '../common/valuation-currency';

// CoinGecko id -> Binance EUR symbol, for long price history. Each pair reaches back
// to the day it opened: 2020-01-03 for BTC and ETH, 2020-11-06 for LTC, 2021-05-28 for
// SOL, against the 365 days CoinGecko's free tier serves.
const BINANCE_EUR: Record<string, string> = {
  bitcoin: 'BTCEUR',
  ethereum: 'ETHEUR',
  litecoin: 'LTCEUR',
  solana: 'SOLEUR',
};

/**
 * What a backfill did, and what it could not do. `unavailable` is empty on a run
 * where every source answered; one entry per source that did not, named and with the
 * reason, because a curve that starts later than it should is not something the
 * shape of the answer would otherwise reveal.
 */
export interface BackfillReport {
  points: number;
  unavailable: Array<{ source: string; reason: string }>;
}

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
    const date = utcToday();
    const byCat: Record<string, Decimal> = {};
    for (const a of v.accounts) {
      const cat = ACCOUNT_CATEGORY[a.type] ?? 'autre';
      byCat[cat] = (byCat[cat] ?? new Decimal(0)).plus(a.valueEur);
    }
    const byCatStr = Object.fromEntries(Object.entries(byCat).map(([k, v]) => [k, v.toFixed(2)]));
    // What the point rested on when it was taken. A snapshot recorded while a
    // source was down is understated for good, and nothing later can tell that
    // from a genuine drop unless the freshness is written down with the figure.
    const breakdown = toJson({
      byCat: byCatStr,
      allocation: v.allocation,
      accounts: v.accounts,
      pricing: v.pricing,
    });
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
    // Demo accounts are frozen sample data: never refresh their prices or snapshots
    // (it would drift the numbers and hit external APIs on every deploy).
    const users = await this.prisma.user.findMany({
      where: { isDemo: false },
      select: { id: true },
    });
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
   * at each past date. Still an approximation on a line without dated lots, which is valued
   * at today's quantity, but a bounded one: that line is only drawn from the day it entered
   * the portfolio (`entryDate`, or `createdAt` when the reader stated nothing).
   * Real snapshots already recorded are never overwritten.
   *
   * A source that was down is named in the answer rather than swallowed. The whole
   * point of this job is depth, and a source that did not answer produces a curve that
   * starts later, which is indistinguishable from a reader who simply owns nothing
   * older. Every outage met on the way is reported alongside the count, so a short
   * history has a reason attached to it instead of looking like a fact.
   */
  async backfillForUser(userId: string): Promise<BackfillReport> {
    const assets = await this.prisma.asset.findMany({
      where: { userId, holdings: { some: {} } },
    });
    const unavailable = new Map<string, string>();
    for (const asset of assets) {
      try {
        if (asset.kind === 'crypto' && asset.coingeckoId) {
          // Prefer Binance long history (EUR pairs, years deep); fall back to CoinGecko 365d.
          const binance = BINANCE_EUR[asset.coingeckoId];
          const long = binance
            ? await this.price.getBinanceDailyEur(binance)
            : { points: [], outage: null };
          if (long.outage) unavailable.set(long.outage.source, long.outage.reason);
          let hist = long.points;
          if (hist.length === 0) hist = await this.price.getMarketChartEur(asset.coingeckoId, 365);
          // Both sources are EUR pairs by construction, hence the name of each.
          await this.storePrices(asset.id, hist, VALUATION_CURRENCY);
        } else if (['etf', 'stock', 'fund'].includes(asset.kind) && asset.ticker) {
          // 'max' reaches back to the fund's inception.
          await this.storeEtfHistory(asset.id, asset.ticker);
        } else if (asset.kind === 'crypto' && asset.ticker) {
          // Crypto added by ticker (no CoinGecko id): Yahoo `<TICKER>-EUR` history.
          await this.storeEtfHistory(asset.id, `${asset.ticker}-EUR`);
        }
      } catch (err) {
        if (err instanceof SourceUnavailableError) unavailable.set(err.source, err.reason);
        this.logger.warn(`Backfill prices failed for asset ${asset.id}: ${(err as Error).message}`);
      }
    }
    const { points } = await this.reconstruct(userId);
    return {
      points,
      unavailable: [...unavailable].map(([source, reason]) => ({ source, reason })),
    };
  }

  /**
   * The currency is passed in rather than assumed. It used to be hard-coded to EUR,
   * which mislabelled the history of anything not quoted in euros — and the
   * valuation, which reads EUR rows, then took dollars or pence for euros. The
   * daily-quote path stores the real currency, so the two disagreed about the very
   * same asset, and the nightly backfill won.
   */
  /**
   * Yahoo history for one symbol. A history whose currency Yahoo did not state
   * is dropped rather than stored: the label used to default to EUR, and a
   * dollar close filed as a euro one is read as a euro one by the valuation.
   */
  private async storeEtfHistory(assetId: string, yahooSymbol: string) {
    const hist = await this.etfPrice.getHistory(yahooSymbol, 'max');
    if (!hist.currency) {
      this.logger.warn(`Yahoo stated no currency for ${yahooSymbol}: history not stored`);
      return;
    }
    await this.storePrices(
      assetId,
      hist.points.map((h) => ({ date: h.date, price: h.close })),
      hist.currency,
    );
  }

  private async storePrices(
    assetId: string,
    points: Array<{ date: string; price: number }>,
    currency: string,
  ) {
    if (points.length === 0) return;
    await this.prisma.priceHistory.createMany({
      data: points.map((p) => ({
        assetId,
        date: new Date(`${p.date}T00:00:00.000Z`),
        price: p.price,
        currency,
      })),
      skipDuplicates: true, // keep any existing (e.g. today's synced) price
    });
  }

  /** Value current holdings + manual balances at every date we have prices for. */
  private async reconstruct(userId: string): Promise<{ points: number }> {
    const holdings = await this.prisma.holding.findMany({
      where: { account: { userId } },
      select: {
        assetId: true,
        quantity: true,
        entryDate: true,
        createdAt: true,
        account: { select: { type: true } },
      },
    });
    const balances = await this.prisma.manualBalance.findMany({
      where: { account: { userId } },
      orderBy: { date: 'asc' },
      select: { accountId: true, date: true, balance: true, account: { select: { type: true } } },
    });
    const prices = await this.prisma.priceHistory.findMany({
      where: { asset: { userId }, currency: VALUATION_CURRENCY },
      orderBy: { date: 'asc' },
      select: { assetId: true, date: true, price: true },
    });
    if (prices.length === 0) return { points: 0 };

    // assetId -> { cat, ascending [time, price] }, cat is the account category holding this asset
    const priceSeries = new Map<string, { cat: string; pts: Array<[number, Decimal]> }>();
    const holdingCat = new Map<string, string>();
    for (const h of holdings) {
      holdingCat.set(h.assetId, ACCOUNT_CATEGORY[h.account.type] ?? 'autre');
    }
    for (const p of prices) {
      const entry = priceSeries.get(p.assetId) ?? {
        cat: holdingCat.get(p.assetId) ?? 'autre',
        pts: [],
      };
      entry.pts.push([p.date.getTime(), new Decimal(p.price.toString())]);
      priceSeries.set(p.assetId, entry);
    }
    // accountId -> { cat, ascending [time, balance] }
    const balSeries = new Map<string, { cat: string; pts: Array<[number, Decimal]> }>();
    for (const b of balances) {
      const entry = balSeries.get(b.accountId) ?? {
        cat: ACCOUNT_CATEGORY[b.account.type] ?? 'autre',
        pts: [],
      };
      const bal = new Decimal(b.balance.toString());
      // Loan balances are debts: store them negative so they subtract from historical net worth.
      entry.pts.push([
        b.date.getTime(),
        isLiabilityAccount(b.account.type) ? bal.abs().neg() : bal,
      ]);
      balSeries.set(b.accountId, entry);
    }

    // Real quantity over time from dated lots (the Trade table). For assets with
    // trades we hold qty(date) = cumulative signed lots up to that date, so history
    // ramps up with purchases instead of assuming today's quantity was always held.
    const trades = await this.prisma.trade.findMany({
      where: { account: { userId }, assetId: { not: null } },
      orderBy: { date: 'asc' },
      select: { assetId: true, date: true, side: true, quantity: true },
    });
    const tradeSeries = new Map<string, Array<[number, Decimal]>>();
    for (const tr of trades) {
      if (!tr.assetId) continue;
      const arr = tradeSeries.get(tr.assetId) ?? [];
      const q = new Decimal(tr.quantity.toString());
      arr.push([tr.date.getTime(), tr.side === 'sell' ? q.neg() : q]);
      tradeSeries.set(tr.assetId, arr);
    }
    // Where a line without dated lots is allowed to begin.
    //
    // The reconstruction has no idea when such a line was bought, and used to value
    // today's quantity at every price it could find, back to the fund's inception: a
    // single line entered two months ago produced 2 769 points and a +175 % change
    // pill on a portfolio that was empty for 2 768 of them. The bound is the day the
    // reader says the line entered the portfolio, and the day the line was created
    // when they say nothing. Before that day the product knows the line was not
    // there, so drawing it is not an approximation but an invention.
    //
    // A line with dated lots is left alone: the lots already say it was held in no
    // quantity before the first buy, and on a line that arrived by restore
    // `createdAt` is the day of the restore, which would throw away the very history
    // the lots prove.
    const holdingStart = holdings.map((h) => startOfUtcDay(h.entryDate ?? h.createdAt).getTime());

    const dates = [...new Set(prices.map((p) => p.date.getTime()))].sort((a, b) => a - b);

    // Each series is read once, left to right, as the dates advance (see `walker` and
    // `accumulator` at the bottom of this file). Every series used to be rescanned from
    // its first point for every date, which is quadratic in the length of the price
    // history: on eight years of daily prices for 24 lines that was 102 million
    // comparisons for 2 921 points, and a reader holding a fund since 2005 would have
    // waited half a minute on a request the web app makes.
    const priceWalker = new Map<string, (t: number) => Decimal | null>();
    const balanceWalker = new Map<string, (t: number) => Decimal | null>();
    const qtyWalker = new Map<string, (t: number) => Decimal>();
    /** Last known price of an asset at or before `t`, null before its first point. */
    const priceAt = (assetId: string, pts: Array<[number, Decimal]>, t: number) => {
      let w = priceWalker.get(assetId);
      if (!w) priceWalker.set(assetId, (w = walker(pts)));
      return w(t);
    };
    /** Last stated balance of an account at or before `t`, null before its first point. */
    const balanceAt = (accountId: string, pts: Array<[number, Decimal]>, t: number) => {
      let w = balanceWalker.get(accountId);
      if (!w) balanceWalker.set(accountId, (w = walker(pts)));
      return w(t);
    };
    /** Quantity held at `t`: the signed lots up to that date, added as the dates pass. */
    const qtyAt = (assetId: string, t: number): Decimal => {
      let w = qtyWalker.get(assetId);
      if (!w) qtyWalker.set(assetId, (w = accumulator(tradeSeries.get(assetId) ?? [])));
      return w(t);
    };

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
      // What the quantities behind this point are. A line with dated lots is held
      // in the quantity the lots say it was held in that day; a line without any
      // is valued at today's quantity, which is an assumption and usually a false
      // one — nothing in the product writes a lot, so a reader who typed their
      // lines by hand gets a history where they always owned what they own now.
      // Counted here because only the writer knows: the figure it produces cannot
      // be told from a genuine one afterwards.
      let assumedQuantities = 0;
      let datedQuantities = 0;
      let net = new Decimal(0);
      // Assets and debts are tracked apart, so a reconstructed point stores the same
      // three honest columns as a live one. They used to be written gross = net,
      // which made the header's gross curve read the net worth over the whole
      // reconstructed history of anyone holding a loan.
      let assets = new Decimal(0);
      let debts = new Decimal(0);
      const byCat: Record<string, Decimal> = {};
      const add = (cat: string, v: Decimal) => {
        net = net.plus(v);
        if (v.isNegative()) debts = debts.plus(v.abs());
        else assets = assets.plus(v);
        byCat[cat] = (byCat[cat] ?? new Decimal(0)).plus(v);
      };
      for (const [i, h] of holdings.entries()) {
        const s = priceSeries.get(h.assetId);
        const dated = tradeSeries.has(h.assetId);
        // Before the line entered the portfolio there is nothing to value, and no
        // counter to increment: it did not weigh zero that day, it was not there.
        if (!dated && t < holdingStart[i]!) continue;
        const price = s ? priceAt(h.assetId, s.pts, t) : null;
        if (!s || !price) continue;
        const qty = dated ? qtyAt(h.assetId, t) : new Decimal(h.quantity.toString());
        if (qty.gt(0)) {
          add(s.cat, qty.mul(price));
          if (dated) datedQuantities++;
          else assumedQuantities++;
        }
      }
      for (const [accountId, s] of balSeries) {
        const bal = balanceAt(accountId, s.pts, t);
        if (bal) add(s.cat, bal);
      }
      // Nothing to record: no holding priced yet at that date and no balance. This
      // used to read `net.lte(0)`, which also threw away every date where the net
      // was genuinely negative — the reconstructed history of anyone carrying more
      // debt than assets began the day they surfaced, while the live daily point
      // above has no such threshold and records their net as it is.
      if (assets.isZero() && debts.isZero()) continue;
      const byCatStr = Object.fromEntries(Object.entries(byCat).map(([k, v]) => [k, v.toFixed(2)]));
      rows.push({
        userId,
        date: new Date(t),
        gross: assets.toFixed(2),
        liabilities: debts.toFixed(2),
        net: net.toFixed(2),
        breakdown: toJson({
          reconstructed: true,
          byCat: byCatStr,
          quantities: { assumed: assumedQuantities, dated: datedQuantities },
        }),
      });
    }
    if (rows.length > 0) {
      await this.prisma.netWorthSnapshot.createMany({ data: rows, skipDuplicates: true });
    }
    return { points: rows.length };
  }
}

/**
 * Reads one ascending [time, value] series as the dates advance, and answers the last
 * value at or before each. The position in the series only ever moves forward, so the
 * whole walk over D dates costs one pass over the series instead of one scan per date.
 * It must be called with non-decreasing `t`, which is what the reconstruction does.
 */
function walker(series: Array<[number, Decimal]>): (t: number) => Decimal | null {
  let i = 0;
  let current: Decimal | null = null;
  return (t: number) => {
    while (i < series.length && series[i]![0] <= t) current = series[i++]![1];
    return current;
  };
}

/** The same walk, summing the values it passes: the quantity held at each date. */
function accumulator(series: Array<[number, Decimal]>): (t: number) => Decimal {
  let i = 0;
  let sum = new Decimal(0);
  return (t: number) => {
    while (i < series.length && series[i]![0] <= t) sum = sum.plus(series[i++]![1]);
    return sum;
  };
}
