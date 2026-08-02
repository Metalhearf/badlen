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
import { startOfUtcDay, utcToday, ymd } from '../common/date-utc';
import { lotAccumulator, lotKey, lotSeries } from '../common/lot-quantity';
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
   * Recompute every stored point from a corrected day onward.
   *
   * A balance corrected on 15 January used to leave the point of 20 January computed
   * from the wrong figure: the four repair routes took the point of the day and left
   * the history as it had been taken, and `backfillForUser` only ever fills dates that
   * are absent. So a reader who corrected an error kept seeing it, on the curve and in
   * every figure drawn from the curve, with nothing to tell them why.
   *
   * The first cost is the recomputation of every point from that day on, which is the
   * same work as a backfill: one ordered pass over the price history rather than a
   * rescan per date, so the time grows with the data and not with its square. That half
   * is held by `common/page-cost.live.test.ts` alone, on a wall clock over years of
   * daily prices, because a rescan sends exactly the statements a walk sends and is
   * instant on anything smaller. What `common/page-cost.test.ts` holds of this path,
   * without a database, is the other half of the same cost: the rewrite sends nine
   * statements whatever the length of the history it walks, so a read added per date
   * reddens the ordinary suite instead of waiting for somebody to run the live file.
   *
   * The second is the loss of what a rewritten point used to record about the day it
   * was taken. That loss is not blind: the rewritten point records the freshness of the
   * *recomputation* instead, so a line the stored price history still cannot reach at
   * that date keeps a mark, freshly earned and true, and one the history can now price
   * loses it, which is the only honest outcome. A point recomputed from complete data
   * is not a point taken during an outage, and drawing it as one would be a new lie.
   */
  async rewriteFrom(userId: string, from: Date): Promise<{ rewritten: number }> {
    const { rewritten } = await this.reconstruct(userId, startOfUtcDay(from));
    return { rewritten };
  }

  /**
   * Yahoo history for one symbol. A history whose currency Yahoo did not state
   * is dropped rather than stored: the label used to default to EUR, and a
   * dollar close filed as a euro one is read as a euro one by the valuation.
   *
   * No caller chooses that label: this method takes a symbol and nothing else, reads
   * the currency off Yahoo's own answer, and hands it down to `storePrices`.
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

  /**
   * The currency is passed in rather than assumed. It used to be hard-coded to EUR,
   * which mislabelled the history of anything not quoted in euros — and the
   * valuation, which reads EUR rows, then took dollars or pence for euros. The
   * daily-quote path stores the real currency, so the two disagreed about the very
   * same asset, and the nightly backfill won.
   *
   * The two callers say it two different ways, and both are inside this file: the
   * crypto branch of `backfillForUser` names `VALUATION_CURRENCY` outright, because
   * both of its sources are EUR pairs by construction, and `storeEtfHistory` forwards
   * what Yahoo stated. Neither of them can reach this method without saying something.
   */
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

  /**
   * Value current holdings + manual balances at every date we have prices for.
   *
   * `rewriteFrom` turns the walk into a correction: every point already stored from
   * that day on is thrown away and recomputed here rather than skipped, which is what
   * makes a balance corrected on 15 January reach the point of 20 January. Without it
   * the walk behaves exactly as it always has, and a date already recorded is left
   * untouched.
   */
  private async reconstruct(
    userId: string,
    rewriteFrom?: Date,
  ): Promise<{ points: number; rewritten: number }> {
    const holdings = await this.prisma.holding.findMany({
      where: { account: { userId } },
      select: {
        accountId: true,
        assetId: true,
        quantity: true,
        entryDate: true,
        createdAt: true,
        worthlessAt: true,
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
    // A reader whose accounts are all dated balances has no price row at all, and
    // their whole history is live points. Their correction still has to reach it, so
    // the walk only gives up early when there is nothing to rewrite either.
    if (prices.length === 0 && !rewriteFrom) return { points: 0, rewritten: 0 };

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

    // Real quantity over time from dated lots (the Trade table). For a line with lots we
    // hold qty(date) = cumulative signed lots up to that date, so history ramps up with
    // purchases instead of assuming today's quantity was always held.
    //
    // Keyed by line — one account, one security — and not by security alone, which is
    // what it was until the reader could type a lot. A fund held on a PEA and on a
    // securities account is two lines, and the series of the security gave each of them
    // the sum of both: two lines of ten shares each were drawn as two lines of twenty,
    // and the rebuilt history of that fund read double for as long as the reader held it
    // twice. Unreachable while lots only arrived by restore or with the demonstration
    // seed, whose portfolio holds nothing twice; reachable the moment a reader types
    // their own.
    const trades = await this.prisma.trade.findMany({
      where: { account: { userId }, assetId: { not: null } },
      orderBy: { date: 'asc' },
      select: { accountId: true, assetId: true, date: true, side: true, quantity: true },
    });
    const tradeSeries = lotSeries(trades);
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
    // And where it stops being worth anything, which is the other end of the same
    // bound. The stored prices of a dead security end on the last day it traded, and
    // the walk below answers the last price at or before each date: without this it
    // holds that final price for every date after it, so a share that fell to nothing
    // in March draws a flat line at its pre-crash value until today. The valuation of
    // the day gets this right and always has; the rebuilt history did not, and the
    // history is the only reason the line was kept rather than deleted.
    const holdingEnd = holdings.map((h) =>
      h.worthlessAt ? startOfUtcDay(h.worthlessAt).getTime() : null,
    );

    const dates = [...new Set(prices.map((p) => p.date.getTime()))].sort((a, b) => a - b);

    // Each series is read once, left to right, as the dates advance (see `walker` and
    // `accumulator` at the bottom of this file). Every series used to be rescanned from
    // its first point for every date, which is quadratic in the length of the price
    // history: on eight years of daily prices for 24 lines that was 102 million
    // comparisons for 2 921 points, and a reader holding a fund since 2005 would have
    // waited half a minute on a request the web app makes.
    const priceWalker = new Map<string, Walk>();
    const balanceWalker = new Map<string, Walk>();
    const qtyWalker = new Map<string, (t: number) => Decimal>();
    /** Last known price of an asset at or before `t`, with its day; null before the first. */
    const priceAt = (assetId: string, pts: Array<[number, Decimal]>, t: number) => {
      let w = priceWalker.get(assetId);
      if (!w) priceWalker.set(assetId, (w = walker(pts)));
      return w(t);
    };
    /** Last stated balance of an account at or before `t`, null before its first point. */
    const balanceAt = (accountId: string, pts: Array<[number, Decimal]>, t: number) => {
      let w = balanceWalker.get(accountId);
      if (!w) balanceWalker.set(accountId, (w = walker(pts)));
      return w(t)?.[1] ?? null;
    };
    /** Quantity of a line at `t`: the signed lots up to that date, added as the dates pass. */
    const qtyAt = (key: string, t: number): Decimal => {
      let w = qtyWalker.get(key);
      if (!w) qtyWalker.set(key, (w = lotAccumulator(tradeSeries.get(key) ?? [])));
      return w(t);
    };

    // The days a correction made stale, read before they are dropped: they have to
    // stay in the walk even when no price row falls on them, which is the case of a
    // history made only of dated balances.
    const stale = rewriteFrom
      ? await this.prisma.netWorthSnapshot.findMany({
          where: { userId, date: { gte: rewriteFrom } },
          select: { date: true },
        })
      : [];
    const staleTimes = stale.map((s) => s.date.getTime());

    // Don't overwrite real snapshots; refresh previously-reconstructed ones.
    await this.prisma.netWorthSnapshot.deleteMany({
      where: { userId, breakdown: { path: ['reconstructed'], equals: true } },
    });
    if (rewriteFrom) {
      await this.prisma.netWorthSnapshot.deleteMany({
        where: { userId, date: { gte: rewriteFrom } },
      });
    }
    const existing = await this.prisma.netWorthSnapshot.findMany({
      where: { userId },
      select: { date: true },
    });
    const existingTimes = new Set(existing.map((s) => s.date.getTime()));
    const walked = [...new Set([...dates, ...staleTimes])].sort((a, b) => a - b);

    const rows: Prisma.NetWorthSnapshotCreateManyInput[] = [];
    for (const t of walked) {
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
      // And what the prices behind it are. A line held that day whose stored history
      // does not reach that far weighs zero in the figure below, exactly as an unpriced
      // line weighs zero in a live point, so it is counted and named the same way. It
      // is what lets a rewritten point earn back the mark it lost: the correction
      // recomputes the value, and the freshness recorded with it is the freshness of
      // the recomputation and never a copy of what the replaced point once said.
      let unpricedHoldings = 0;
      let oldestPriceUsed: number | null = null;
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
        const key = lotKey(h.accountId, h.assetId);
        const dated = tradeSeries.has(key);
        // Before the line entered the portfolio there is nothing to value, and no
        // counter to increment: it did not weigh zero that day, it was not there.
        if (!dated && t < holdingStart[i]!) continue;
        // From the day it died it is worth zero, and that zero is a fact rather than a
        // hole: no `unpricedHoldings`, exactly as the live valuation counts it apart
        // from the lines it could not price. Read before the price, so no stored quote
        // can contradict the declaration, and dated lots change nothing about it: a
        // security that stopped existing stopped existing for every lot of it.
        //
        // The stated day itself is already zero, rather than the day after it. That
        // costs the last day the share still quoted, and it buys the one thing worth
        // more: the live valuation zeroes a declared line the moment the declaration
        // exists, so any other rule here would have a rewritten point of today
        // contradict the total on the same screen.
        const end = holdingEnd[i]!;
        if (end !== null && t >= end) continue;
        const qty = dated ? qtyAt(key, t) : new Decimal(h.quantity.toString());
        // Nor is a line the lots say was not held yet, or was fully sold.
        if (!qty.gt(0)) continue;
        const known = s ? priceAt(h.assetId, s.pts, t) : null;
        if (!s || !known) {
          unpricedHoldings++;
          continue;
        }
        const [priceTime, price] = known;
        if (oldestPriceUsed === null || priceTime < oldestPriceUsed) oldestPriceUsed = priceTime;
        add(s.cat, qty.mul(price));
        if (dated) datedQuantities++;
        else assumedQuantities++;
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
          // The same block a live point writes, and read back by the same reader. A
          // rebuilt point is not exempt from saying what its figure rested on: it
          // rests on stored prices rather than on a source answering, and a line those
          // prices cannot reach that far back understates it just as plainly.
          pricing: {
            unpricedHoldings,
            asOf: oldestPriceUsed === null ? null : ymd(new Date(oldestPriceUsed)),
          },
        }),
      });
    }
    if (rows.length > 0) {
      await this.prisma.netWorthSnapshot.createMany({ data: rows, skipDuplicates: true });
    }
    return { points: rows.length, rewritten: staleTimes.length };
  }
}

/**
 * Reads one ascending [time, value] series as the dates advance, and answers the last
 * pair at or before each. The position in the series only ever moves forward, so the
 * whole walk over D dates costs one pass over the series instead of one scan per date.
 * It must be called with non-decreasing `t`, which is what the reconstruction does.
 *
 * The day comes back with the value, and not only the value: a rebuilt point records
 * how old the prices behind it are, exactly as a live one does, and that is the oldest
 * of the days answered here.
 */
type Walk = (t: number) => [number, Decimal] | null;

function walker(series: Array<[number, Decimal]>): Walk {
  let i = 0;
  let current: [number, Decimal] | null = null;
  return (t: number) => {
    while (i < series.length && series[i]![0] <= t) current = series[i++]!;
    return current;
  };
}

/* The same walk over the lots of a line, summing what it passes, is `lotAccumulator` in
 * common/lot-quantity.ts: the quantity a line is held in is one rule, and the rebuilt
 * history and the live valuation read it from the same place. */
