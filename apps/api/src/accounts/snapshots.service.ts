import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '../generated/prisma/client';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';
import { PriceService } from '../integrations/price.service';
import { SourceUnavailableError } from '../integrations/http';
import { EtfPriceService } from '../integrations/etf-price.service';
import { storedCategoryOf } from '@badlen/shared';
import { ValuationService } from './valuation.service';
import { startOfUtcDay, utcToday, ymd } from '../common/date-utc';
import { historyValuer } from '../common/history-valuation';
import { toJson } from '../common/json';
import { AMOUNT_CEILING, fitsAmountColumn } from '../common/decimal-input';
import { msgWith } from '../common/errors';
import { VALUATION_CURRENCY } from '../common/valuation-currency';
import { readLots } from '../common/lot-quantity';
import { recordQuote } from '../positions/quote-refresh.service';

// CoinGecko id -> Binance EUR symbol, for long price history. Each pair reaches back
// to the day it opened: 2020-01-03 for BTC and ETH, 2020-11-06 for LTC, 2021-05-28 for
// SOL, against the 365 days CoinGecko's free tier serves.
export const BINANCE_EUR: Record<string, string> = {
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
  /**
   * Lines the rebuilt points could not price, one entry per security, with how many
   * points it understated and over which stretch.
   *
   * `unavailable` is about a source that did not answer, and it is empty on the run that
   * matters most here: a source answering perfectly well with a history that does not
   * reach back far enough leaves every one of those points marked, and a report of no
   * outages reads as a run that fixed everything. What a reader re-running a backfill
   * asks is why the marks are still there, and this is the answer.
   */
  unpriced: UnpricedLine[];
  /**
   * Days the walk valued past what a money column holds, and therefore did not write.
   * Counted for the same reason `unavailable` is: a curve with a hole in it is not
   * something the shape of the answer would otherwise reveal.
   */
  outOfRange: number;
}

/** One security the rebuilt history could not price, and what that cost the curve. */
export interface UnpricedLine {
  asset: string;
  /** Points written on a valuation missing this line. */
  points: number;
  /** First and last such point (YYYY-MM-DD), equal when there is only one. */
  from: string;
  to: string;
}

/**
 * Whether today's point was recorded, and why it was not.
 *
 * A point is one thing this application derives rather than one thing a reader typed,
 * and it is taken on the way out of a dozen writes that have already succeeded. So it
 * answers rather than throws: the caller who asked for the point says so to the reader
 * (`POST /snapshots/run`), the caller who asked for something else notes it and answers
 * the success that actually happened.
 */
export type SnapshotOutcome = { recorded: true } | { recorded: false; reason: string };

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

  async runForUser(userId: string): Promise<SnapshotOutcome> {
    const v = await this.valuation.computeForUser(userId);
    const date = utcToday();
    const byCat: Record<string, Decimal> = {};
    for (const a of v.accounts) {
      const cat = storedCategoryOf(a);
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
    // A net worth is a sum of products of columns each of which was accepted on its own,
    // so it reaches widths no field of it could. Refused here rather than in PostgreSQL,
    // which answers a numeric overflow that reads as a broken server; and refused rather
    // than clamped, because a point pinned at the ceiling is a figure nobody typed
    // sitting in the history chart, indistinguishable ever after from a real one.
    const outsized = (
      [
        ['gross', v.netWorth.gross],
        ['liabilities', v.netWorth.liabilities],
        ['net', v.netWorth.net],
      ] as const
    ).find(([, figure]) => !fitsAmountColumn(figure));
    if (outsized) {
      const reason = msgWith('snapshot.outOfRange', [outsized[1], AMOUNT_CEILING.toFixed(2)]);
      this.logger.warn(`Snapshot out of range for user ${userId}: ${outsized[0]}=${outsized[1]}`);
      return { recorded: false, reason };
    }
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
    return { recorded: true };
  }

  /**
   * The whole time the nightly run may spend waiting out refusals the price sources
   * state themselves, shared by every user it walks.
   *
   * Keyless, CoinGecko refuses the sixth distinct call made inside a minute and asks
   * for the rest of that minute back. The walk below asks per coin, so a portfolio of
   * six coins Binance does not cover loses the sixth one's history outright, and a
   * longer one loses every coin after the fifth: the run finishes inside the minute it
   * was refused in. Nobody is waiting for this job at two in the morning, so it waits
   * rather than coming back short. Bounded all the same, because a job with no end is
   * a job still running at nine.
   */
  private static readonly NIGHTLY_RETRY_BUDGET_MS = 15 * 60_000;

  @Cron(CronExpression.EVERY_DAY_AT_2AM)
  async runForAll(): Promise<void> {
    // The demo account is sample data, re-anchored by its own seed: never refresh its
    // prices or snapshots, which would drift the numbers and call external APIs.
    const users = await this.prisma.user.findMany({
      where: { isDemo: false },
      select: { id: true },
    });
    const deadline = Date.now() + SnapshotsService.NIGHTLY_RETRY_BUDGET_MS;
    for (const u of users) {
      try {
        await this.backfillForUser(u.id, { retryBudgetMs: Math.max(0, deadline - Date.now()) });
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
   *
   * `retryBudgetMs` is the whole time this run may spend waiting out a refusal a source
   * states itself, and zero is the answer for every caller a reader is waiting behind:
   * the three account routes and `POST /snapshots/backfill` report the refusal instead
   * of holding the request open for the minute CoinGecko asks for. The nightly run is
   * the one caller that waits.
   */
  async backfillForUser(
    userId: string,
    { retryBudgetMs = 0 }: { retryBudgetMs?: number } = {},
  ): Promise<BackfillReport> {
    const assets = await this.prisma.asset.findMany({
      where: { userId, holdings: { some: {} } },
    });
    const deadline = Date.now() + retryBudgetMs;
    const budget = () => Math.max(0, deadline - Date.now());
    const unavailable = new Map<string, string>();
    for (const asset of assets) {
      try {
        // Whether the source had anything, null for an asset no source is asked about.
        let answered: boolean | null = null;
        if (asset.kind === 'crypto' && asset.coingeckoId) {
          // Prefer Binance long history (EUR pairs, years deep); fall back to CoinGecko 365d.
          const binance = BINANCE_EUR[asset.coingeckoId];
          const long = binance
            ? await this.price.getBinanceDailyEur(binance)
            : { points: [], outage: null };
          if (long.outage) unavailable.set(long.outage.source, long.outage.reason);
          let hist = long.points;
          if (hist.length === 0) {
            hist = await this.price.getMarketChartEur(asset.coingeckoId, 365, budget());
          }
          // Both sources are EUR pairs by construction, hence the name of each.
          await this.storePrices(asset.id, hist, VALUATION_CURRENCY);
          answered = hist.length > 0;
        } else if (['etf', 'stock', 'fund'].includes(asset.kind) && asset.ticker) {
          // 'max' reaches back to the fund's inception.
          answered = await this.storeEtfHistory(asset.id, asset.ticker, budget());
        } else if (asset.kind === 'crypto' && asset.ticker && !asset.contract) {
          // Crypto added by ticker (no CoinGecko id): Yahoo `<TICKER>-EUR` history. Never a
          // chain token, whose ticker is its contract's choice (see `yahooSymbol`).
          answered = await this.storeEtfHistory(asset.id, `${asset.ticker}-EUR`, budget());
        }
        if (answered !== null)
          await recordQuote(this.prisma, [asset.id], answered ? null : 'empty');
      } catch (err) {
        if (err instanceof SourceUnavailableError) {
          unavailable.set(err.source, err.reason);
          await recordQuote(this.prisma, [asset.id], err.reason);
        }
        this.logger.warn(`Backfill prices failed for asset ${asset.id}: ${(err as Error).message}`);
      }
    }
    const { points, outOfRange, unpriced } = await this.reconstruct(userId);
    return {
      points,
      unavailable: [...unavailable].map(([source, reason]) => ({ source, reason })),
      outOfRange,
      unpriced,
    };
  }

  /**
   * The securities a walk could not price, as the reader knows them.
   *
   * Names are read here rather than carried down from the holdings, because the walk
   * needs none: a run that priced everything asks nothing, which is every run on a
   * healthy portfolio.
   */
  private async nameAssets(
    unpriced: Map<string, { points: number; from: number; to: number }>,
  ): Promise<UnpricedLine[]> {
    if (unpriced.size === 0) return [];
    const named = await this.prisma.asset.findMany({
      where: { id: { in: [...unpriced.keys()] } },
      select: { id: true, name: true },
    });
    const byId = new Map(named.map((a) => [a.id, a.name]));
    return [...unpriced]
      .sort(([, a], [, b]) => b.points - a.points)
      .map(([assetId, { points, from, to }]) => ({
        asset: byId.get(assetId) ?? assetId,
        points,
        from: ymd(new Date(from)),
        to: ymd(new Date(to)),
      }));
  }

  /**
   * Recompute every stored point from a corrected day onward.
   *
   * Without this, a balance corrected on 15 January leaves the point of 20 January
   * computed from the wrong figure: a repair route takes the point of the day and leaves
   * the history as it was taken, and `backfillForUser` only ever fills dates that are
   * absent. A reader who corrected an error keeps seeing it, on the curve and in every
   * figure drawn from the curve, with nothing to tell them why.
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
   * The second is the loss of what the rewritten point recorded about the day it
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
   * is dropped rather than stored: defaulting the label to EUR files a dollar close as a
   * euro one, and the valuation reads it as a euro one.
   *
   * No caller chooses that label: this method takes a symbol and nothing else, reads
   * the currency off Yahoo's own answer, and hands it down to `storePrices`. Answers
   * whether Yahoo had any close for it.
   */
  private async storeEtfHistory(
    assetId: string,
    yahooSymbol: string,
    retryBudgetMs = 0,
  ): Promise<boolean> {
    const hist = await this.etfPrice.getHistory(yahooSymbol, 'max', retryBudgetMs);
    if (!hist.currency) {
      this.logger.warn(`Yahoo stated no currency for ${yahooSymbol}: history not stored`);
      return false;
    }
    await this.storePrices(
      assetId,
      hist.points.map((h) => ({ date: h.date, price: h.close })),
      hist.currency,
    );
    return hist.points.length > 0;
  }

  /**
   * The currency is passed in rather than assumed. Hard-coded to EUR, it mislabels the
   * history of anything not quoted in euros, and the valuation, which reads EUR rows,
   * then takes dollars or pence for euros. The daily-quote path stores the real
   * currency, so the two would disagree about the very same asset and the nightly
   * backfill would win.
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
  ): Promise<{
    points: number;
    rewritten: number;
    outOfRange: number;
    unpriced: UnpricedLine[];
  }> {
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
    if (prices.length === 0 && !rewriteFrom)
      return { points: 0, rewritten: 0, outOfRange: 0, unpriced: [] };

    // Real quantity over time from dated lots (the Trade table). For a line with lots we
    // hold qty(date) = cumulative signed lots up to that date, so history ramps up with
    // purchases instead of assuming today's quantity was always held.
    //
    // Keyed by line, one account and one security, and never by security alone. A fund
    // held on a PEA and on a securities account is two lines, and a series keyed by the
    // security alone gives each of them the sum of both: two lines of ten shares each are
    // drawn as two lines of twenty, and the rebuilt history of that fund reads double for
    // as long as the reader holds it twice.
    const trades = await readLots(this.prisma, {
      where: { account: { userId }, assetId: { not: null } },
      order: 'walk',
      select: { accountId: true, assetId: true, date: true, side: true, quantity: true },
    });

    const dates = [...new Set(prices.map((p) => p.date.getTime()))].sort((a, b) => a - b);

    // What one day was worth, line by line, is `historyValuer` in common: every rule about
    // an entry date, a worthless declaration, a dated quantity against an assumed one and
    // a price the history cannot reach lives there, with the reasons. It moved out of this
    // loop the day one account's own curve had to be drawn on the accounts screen: the
    // stored point below breaks a day down by category and by nothing finer, so that
    // screen has to value the account, and valuing it a second way is how two curves of
    // one holding come to disagree.
    //
    // The parts come back keyed by account and are filed under the category of *that*
    // account here. The category of the last account found holding the security is the
    // wrong one for a fund held on a PEA and on a CTO at once.
    const valueDay = historyValuer({
      holdings,
      balances: balances.map((b) => ({ ...b, accountType: b.account.type })),
      prices,
      lots: trades,
    });
    const accountCat = new Map<string, string>();
    for (const h of holdings) {
      accountCat.set(h.accountId, storedCategoryOf(h.account));
    }
    for (const b of balances) {
      accountCat.set(b.accountId, storedCategoryOf(b.account));
    }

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
    // Counted over the points actually written, and not over the days walked: a day
    // whose point was dropped carries no mark and is nothing the reader can see.
    const unpriced = new Map<string, { points: number; from: number; to: number }>();
    let outOfRange = 0;
    for (const [n, t] of walked.entries()) {
      if (existingTimes.has(t)) continue;
      // A long walk hands the loop back now and then, so other readers' requests interleave.
      if (n % 100 === 99) await new Promise((resolve) => setImmediate(resolve));
      // What the quantities and the prices behind this point are, counted by the valuer
      // because only the writer knows: the figure an assumed quantity produces cannot be
      // told from a genuine one afterwards, and a line whose stored prices do not reach
      // that far weighs zero here exactly as an unpriceable line weighs zero in a live
      // point. That record is what lets a rewritten point earn back the mark it lost.
      const day = valueDay(t);
      let net = new Decimal(0);
      // Assets and debts are tracked apart, so a reconstructed point stores the same
      // three honest columns as a live one. Written gross = net, they make the header's
      // gross curve read the net worth over the whole reconstructed history of anyone
      // holding a loan.
      let assets = new Decimal(0);
      let debts = new Decimal(0);
      const byCat: Record<string, Decimal> = {};
      // Part by part rather than account by account, so the sign that sorts an asset from
      // a debt is the sign of each figure.
      //
      // Which is NOT the rule the live point applies, and the two answer differently on
      // exactly one shape: an overdrawn account whose type is not a loan. Here its
      // negative balance is a debt and raises `liabilities`; in `ValuationService` only
      // `isLiabilityAccount` makes a debt, so the same balance lowers `gross` and leaves
      // `liabilities` at zero. `net` agrees either way, which is why nothing has ever
      // shown it; `gross` does not, so the header's gross curve steps on the day a live
      // point meets a reconstructed one, on any reader who has ever been overdrawn.
      // Neither rule is written down anywhere as the product's answer, and picking one
      // rewrites stored history, so this says what the two do rather than pretending
      // they do the same thing.
      for (const part of day.parts) {
        const cat = accountCat.get(part.accountId) ?? 'autre';
        net = net.plus(part.value);
        if (part.value.isNegative()) debts = debts.plus(part.value.abs());
        else assets = assets.plus(part.value);
        byCat[cat] = (byCat[cat] ?? new Decimal(0)).plus(part.value);
      }
      // Nothing to record: no holding priced yet at that date and no balance. Read as
      // `net.lte(0)`, this also throws away every date where the net is genuinely
      // negative: the reconstructed history of anyone carrying more debt than assets
      // begins the day they surfaced, while the live daily point above has no such
      // threshold and records their net as it is.
      if (assets.isZero() && debts.isZero()) continue;
      // The same ceiling the live point above is held to, for the same reason: this
      // walk sums the same products of the same columns, so a day it values past what
      // a money column writes is a day it cannot record. Dropped rather than clamped.
      if (![assets, debts, net].every((figure) => fitsAmountColumn(figure))) {
        outOfRange += 1;
        continue;
      }
      for (const assetId of day.unpricedAssets) {
        const seen = unpriced.get(assetId);
        if (seen) {
          seen.points += 1;
          seen.to = t;
        } else {
          unpriced.set(assetId, { points: 1, from: t, to: t });
        }
      }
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
          quantities: { assumed: day.assumedQuantities, dated: day.datedQuantities },
          // The same block a live point writes, and read back by the same reader. A
          // rebuilt point is not exempt from saying what its figure rested on: it
          // rests on stored prices rather than on a source answering, and a line those
          // prices cannot reach that far back understates it just as plainly.
          pricing: {
            unpricedHoldings: day.unpricedHoldings,
            asOf: day.oldestPriceUsed === null ? null : ymd(new Date(day.oldestPriceUsed)),
          },
        }),
      });
    }
    if (rows.length > 0) {
      await this.prisma.netWorthSnapshot.createMany({ data: rows, skipDuplicates: true });
    }
    if (outOfRange > 0) {
      this.logger.warn(`${outOfRange} reconstructed points out of range for user ${userId}`);
    }
    return {
      points: rows.length,
      rewritten: staleTimes.length,
      outOfRange,
      unpriced: await this.nameAssets(unpriced),
    };
  }
}

/* What a past day was worth, line by line, is `historyValuer` in common/history-valuation.ts,
 * and the quantity a line was held in that day is `lotAccumulator` in common/lot-quantity.ts.
 * Both are one rule read from one place: the rebuilt history above, the live valuation and
 * one account's own curve on the accounts screen all ask them rather than each other. */
