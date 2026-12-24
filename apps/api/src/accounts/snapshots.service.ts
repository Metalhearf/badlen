import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { JsonValue } from '@prisma/orm-postgres/contract-builder';
import type { BigNumber } from '@prisma/orm-postgres/runtime';
import { Decimal } from 'decimal.js';
import { toBig } from '../prisma/columns';
import { DB, type Db, type Tx } from '../prisma/db';
import { COINGECKO, PriceService, type BinanceHistory } from '../integrations/price.service';
import { SourceUnavailableError } from '../integrations/http';
import { EtfPriceService, YAHOO } from '../integrations/etf-price.service';
import { EARLIEST_STATED_DAY, storedCategoryOf } from '@badlen/shared';
import { ValuationService } from './valuation.service';
import { startOfUtcDay, utcToday, ymd } from '../common/date-utc';
import { historyValuer, priceSeriesOf, type HistoryPrice } from '../common/history-valuation';
import { toJson } from '../common/json';
import { AMOUNT_CEILING, fitsAmountColumn } from '../common/decimal-input';
import { msgWith } from '../common/errors';
import { VALUATION_CURRENCY, storablePrice } from '../common/valuation-currency';
import { LOT_WALK } from '../common/lot-quantity';
import { recordQuote } from '../positions/quote-refresh.service';
import { latestPriceMap } from './counted-cost';

const DAY_MS = 86_400_000;
const SNAPSHOT_WRITE_BATCH = 1_000;

// CoinGecko id -> Binance EUR symbol: years of history against CoinGecko's free 365 days.
export const BINANCE_EUR: Record<string, string> = {
  bitcoin: 'BTCEUR',
  ethereum: 'ETHEUR',
  litecoin: 'LTCEUR',
  solana: 'SOLEUR',
};

/**
 * What a backfill did, and what it could not do. `unavailable` names each source that did
 * not answer: a curve starting late would otherwise look like a fact.
 */
export interface BackfillReport {
  points: number;
  unavailable: Array<{ source: string; reason: string }>;
  /**
   * Lines the rebuilt points could not price, with how many points and over which stretch:
   * a source can answer fine with a history too short, and leave the marks in place.
   */
  unpriced: UnpricedLine[];
  /** Days valued past what a money column holds, and therefore not written. */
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
 * Whether today's point was recorded, and why not. It answers rather than throws because
 * it is taken after writes that already succeeded.
 */
export type SnapshotOutcome = { recorded: true } | { recorded: false; reason: string };

/** The holdings whose securities a backfill asks the sources about: one line, or one account's. */
export type BackfillLines = { id: string } | { accountId: string };

/** One point as the walk writes it. */
interface SnapshotRow {
  userId: string;
  date: Date;
  gross: BigNumber;
  liabilities: BigNumber;
  net: BigNumber;
  breakdown: JsonValue;
}

/** Records a daily net-worth point per user, powering the evolution charts. */
@Injectable()
export class SnapshotsService {
  private readonly logger = new Logger(SnapshotsService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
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
    // Freshness is stored with the figure: a point taken during an outage is understated for good.
    const breakdown = toJson({
      byCat: byCatStr,
      allocation: v.allocation,
      accounts: v.accounts,
      pricing: v.pricing,
    });
    // A sum of products outgrows any one column. Refused here rather than as a PostgreSQL
    // overflow, and never clamped: a point pinned at the ceiling would pass for a real one.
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
    const point = {
      gross: toBig(v.netWorth.gross),
      liabilities: toBig(v.netWorth.liabilities),
      net: toBig(v.netWorth.net),
      breakdown,
    };
    await this.db.orm.public.NetWorthSnapshot.upsert({
      create: { userId, date, ...point },
      update: point,
      conflictOn: ['userId', 'date'],
    });
    return { recorded: true };
  }

  /**
   * Time the nightly run may spend, across all users, waiting out a source's own refusals:
   * keyless CoinGecko refuses the sixth call in a minute, and nobody waits on this job.
   */
  private static readonly NIGHTLY_RETRY_BUDGET_MS = 15 * 60_000;

  @Cron(CronExpression.EVERY_DAY_AT_2AM)
  async runForAll(): Promise<void> {
    // The demo is re-anchored by its own seed; refreshing it would drift it and call out.
    const users = await this.db.orm.public.User.where({ isDemo: false })
      .select('id')
      .orderBy((u) => u.id.asc())
      .all();
    const deadline = Date.now() + SnapshotsService.NIGHTLY_RETRY_BUDGET_MS;
    for (const [i, u] of users.entries()) {
      // An equal share of what is left, so one wide portfolio cannot spend every reader's wait.
      const share = Math.max(0, deadline - Date.now()) / (users.length - i);
      try {
        await this.backfillForUser(u.id, { retryBudgetMs: share });
        await this.runForUser(u.id);
      } catch (err) {
        this.logger.error(`Snapshot failed for user ${u.id}`, err as Error);
      }
    }
  }

  /**
   * Fetches daily price history for held assets, then rebuilds past net worth from it. A
   * line without dated lots is valued at today's quantity, but only from the day it entered
   * the portfolio (`entryDate`, else `createdAt`). Real snapshots are never overwritten, and
   * every source outage is reported rather than swallowed.
   *
   * `retryBudgetMs` is zero for every caller a reader waits behind; only the nightly run waits.
   * `lines` narrows the sources asked to the lines a write touched; the rebuild stays whole.
   */
  async backfillForUser(
    userId: string,
    { retryBudgetMs = 0, lines }: { retryBudgetMs?: number; lines?: BackfillLines } = {},
  ): Promise<BackfillReport> {
    const assets = await this.db.orm.public.Asset.where({ userId })
      .where((a) => (lines ? a.holdings.some(lines) : a.holdings.some()))
      .all();
    const deadline = Date.now() + retryBudgetMs;
    const budget = () => Math.max(0, deadline - Date.now());
    const unavailable = new Map<string, SourceUnavailableError>();
    // A source down for one asset is down for the next: asking again only makes the reader wait again.
    const ask = <T>(source: string, call: () => Promise<T>) => {
      const known = unavailable.get(source);
      return known ? Promise.reject(known) : call();
    };
    // Binance cut short after some pages is slow, not down: only one that gave nothing is skipped.
    let binanceDown = false;
    for (const asset of assets) {
      try {
        // null for an asset no source is asked about.
        let answered: boolean | null = null;
        if (asset.kind === 'crypto' && asset.coingeckoId) {
          // Prefer Binance long history (EUR pairs, years deep); fall back to CoinGecko 365d.
          const binance = BINANCE_EUR[asset.coingeckoId];
          const long: BinanceHistory =
            binance && !binanceDown
              ? await this.price.getBinanceDailyEur(binance)
              : { points: [], outage: null };
          if (long.outage) unavailable.set(long.outage.source, long.outage);
          binanceDown ||= long.outage !== null && long.points.length === 0;
          let hist = long.points;
          if (hist.length === 0) {
            const coin = asset.coingeckoId;
            hist = await ask(COINGECKO, () => this.price.getMarketChartEur(coin, 365, budget()));
          }
          // Both sources are EUR pairs by construction, hence the name of each.
          await this.storePrices(asset.id, hist, VALUATION_CURRENCY);
          answered = hist.length > 0;
        } else if (['etf', 'stock', 'fund'].includes(asset.kind) && asset.ticker) {
          const ticker = asset.ticker;
          answered = await ask(YAHOO, () => this.storeEtfHistory(asset.id, ticker, budget()));
        } else if (asset.kind === 'crypto' && asset.ticker && !asset.contract) {
          // Crypto added by ticker (no CoinGecko id): Yahoo `<TICKER>-EUR` history. Never a
          // chain token, whose ticker is its contract's choice (see `yahooSymbol`).
          const symbol = `${asset.ticker}-EUR`;
          answered = await ask(YAHOO, () => this.storeEtfHistory(asset.id, symbol, budget()));
        }
        if (answered !== null) await recordQuote(this.db, [asset.id], answered ? null : 'empty');
      } catch (err) {
        if (err instanceof SourceUnavailableError) {
          unavailable.set(err.source, err);
          await recordQuote(this.db, [asset.id], err.reason);
        }
        this.logger.warn(`Backfill prices failed for asset ${asset.id}: ${(err as Error).message}`);
      }
    }
    const { points, outOfRange, unpriced } = await this.reconstruct(userId);
    return {
      points,
      unavailable: [...unavailable].map(([source, { reason }]) => ({ source, reason })),
      outOfRange,
      unpriced,
    };
  }

  /** The securities a walk could not price, by name; read only when there are some. */
  private async nameAssets(
    db: Tx,
    unpriced: Map<string, { points: number; from: number; to: number }>,
  ): Promise<UnpricedLine[]> {
    if (unpriced.size === 0) return [];
    const named = await db.orm.public.Asset.where((a) => a.id.in([...unpriced.keys()]))
      .select('id', 'name')
      .all();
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
   * Recompute every stored point from a corrected day onward, so a balance corrected on
   * 15 January reaches the point of 20 January (a backfill only fills absent dates).
   *
   * One ordered pass, a fixed nine statements whatever the history's length
   * (`common/page-cost.test.ts`). A rewritten point records the freshness of the
   * recomputation, not of the day it was first taken.
   */
  async rewriteFrom(userId: string, from: Date): Promise<{ rewritten: number }> {
    const { rewritten } = await this.reconstruct(userId, startOfUtcDay(from));
    return { rewritten };
  }

  /**
   * Yahoo history for one symbol, filed in the currency Yahoo states; dropped when it states
   * none, since defaulting to EUR would pass a dollar close for a euro one. Answers whether
   * Yahoo had any close.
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
   * The currency is passed in rather than assumed: hard-coded to EUR, a dollar history would
   * be valued as euros, against the daily-quote path that stores the real currency.
   */
  private async storePrices(
    assetId: string,
    points: Array<{ date: string; price: number }>,
    currency: string,
  ) {
    const kept = points.filter((p) => storablePrice(p.price));
    if (kept.length === 0) return;
    await this.db.orm.public.PriceHistory.createAndCount(
      kept.map((p) => ({
        assetId,
        date: new Date(`${p.date}T00:00:00.000Z`),
        price: toBig(p.price),
        currency,
      })),
      { onConflict: 'skip' }, // keeps today's synced price
    );
  }

  /**
   * Value holdings and manual balances at every priced date, leaving recorded dates alone;
   * with `rewriteFrom`, only the points from that day on are dropped and recomputed.
   */
  private reconstruct(userId: string, rewriteFrom?: Date) {
    // One walk per reader at a time: a second would drop the rows the first is writing.
    return this.db.transaction(
      async (tx) => {
        await tx.execute(
          tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${`badlen:snapshots:${userId}`}))`
            .affectedCount()
            .build(),
        );
        return this.walk(tx, userId, rewriteFrom);
      },
      { timeout: 120_000 },
    );
  }

  private async walk(
    db: Tx,
    userId: string,
    rewriteFrom?: Date,
  ): Promise<{
    points: number;
    rewritten: number;
    outOfRange: number;
    unpriced: UnpricedLine[];
  }> {
    const holdings = await db.orm.public.Holding.where((h) => h.account.some({ userId }))
      .select('accountId', 'assetId', 'quantity', 'entryDate', 'createdAt', 'worthlessAt')
      .include('account', (a) => a.select('type'))
      .all();
    const balances = await db.orm.public.ManualBalance.where((b) => b.account.some({ userId }))
      .orderBy((b) => b.date.asc())
      .select('accountId', 'date', 'balance')
      .include('account', (a) => a.select('type'))
      .all();
    // A rewrite reads the history from its day on, plus the one quote each line stands on then.
    const since: HistoryPrice[] = rewriteFrom
      ? [...(await latestPriceMap(db, userId, rewriteFrom))].map(([assetId, p]) => ({
          assetId,
          ...p,
        }))
      : [];
    const prices = since.concat(
      await db.orm.public.PriceHistory.where({ currency: VALUATION_CURRENCY })
        .where((p) => p.asset.some({ userId }))
        .with((q) => rewriteFrom && q.where((p) => p.date.gte(rewriteFrom)))
        .orderBy((p) => p.date.asc())
        .select('assetId', 'date', 'price')
        .all(),
    );

    // Dated lots give a line its real quantity over time. Keyed by account and security, never
    // security alone, or a fund held on two accounts draws each line at the sum of both.
    const trades = await db.orm.public.Trade.where((t) => t.account.some({ userId }))
      .where((t) => t.assetId.isNotNull())
      .orderBy(LOT_WALK)
      .select('accountId', 'assetId', 'date', 'side', 'quantity')
      .all();

    const floor = rewriteFrom?.getTime() ?? -Infinity;
    const dates = [...new Set(prices.map((p) => p.date.getTime()))]
      .filter((t) => t >= floor)
      .sort((a, b) => a - b);

    // `historyValuer` is the one rule for a past day, shared with one account's own curve.
    // Its parts are filed under their own account's category, right for a fund held twice.
    const valueDay = historyValuer({
      holdings,
      balances: balances.map((b) => ({ ...b, accountType: b.account!.type })),
      prices: priceSeriesOf(prices),
      lots: trades,
    });
    const accountCat = new Map<string, string>();
    for (const h of holdings) {
      accountCat.set(h.accountId, storedCategoryOf(h.account!));
    }
    for (const b of balances) {
      accountCat.set(b.accountId, storedCategoryOf(b.account!));
    }

    // Every row dropped is walked again, priced day or not: a rewritten point may sit on a weekend.
    // A rewrite drops only from its day: nothing before it rests on what changed.
    const dropped = db.orm.public.NetWorthSnapshot.where({ userId }).where((s, { fns }) =>
      rewriteFrom
        ? s.date.gte(rewriteFrom)
        : fns.raw`${s.breakdown} -> 'reconstructed' = 'true'::jsonb`.returns('pg/bool@1'),
    );
    const dropTimes = (await dropped.select('date').all()).map((s) => s.date.getTime());
    await dropped.deleteAndCount();
    const existing = rewriteFrom
      ? []
      : await db.orm.public.NetWorthSnapshot.where({ userId }).select('date').all();
    const existingTimes = new Set(existing.map((s) => s.date.getTime()));

    // At night, also every day missing between the first live point and the last, so a history
    // lost to an earlier walk comes back by itself.
    const gaps: number[] = [];
    if (!rewriteFrom && existingTimes.size > 0) {
      const held = new Set([...existingTimes].map((t) => startOfUtcDay(new Date(t)).getTime()));
      // Within the window a balance may be stated in: a point dated year 1 walked 3.65 million days.
      const first = Math.max(
        startOfUtcDay(new Date(Math.min(...existingTimes))).getTime(),
        Date.parse(EARLIEST_STATED_DAY),
      );
      const last = Math.min(Math.max(...existingTimes), utcToday().getTime());
      for (let t = first; t < last; t += DAY_MS) if (!held.has(t)) gaps.push(t);
    }
    const walked = [...new Set([...dates, ...dropTimes, ...gaps])].sort((a, b) => a - b);

    let rows: SnapshotRow[] = [];
    let points = 0;
    const flush = async () => {
      if (rows.length === 0) return;
      await db.orm.public.NetWorthSnapshot.createAndCount(rows, { onConflict: 'skip' });
      points += rows.length;
      rows = [];
    };
    // Counted over the points written, not the days walked.
    const unpriced = new Map<string, { points: number; from: number; to: number }>();
    let outOfRange = 0;
    for (const [n, t] of walked.entries()) {
      if (existingTimes.has(t)) continue;
      // A long walk hands the loop back now and then, so other readers' requests interleave.
      if (n % 100 === 99) await new Promise((resolve) => setImmediate(resolve));
      // Assumed quantities and unpriced lines are recorded now: afterwards the figure cannot tell.
      const day = valueDay(t);
      let net = new Decimal(0);
      // Kept apart so a rebuilt point stores gross, liabilities and net like a live one.
      let assets = new Decimal(0);
      let debts = new Decimal(0);
      const byCat: Record<string, Decimal> = {};
      // A negative part is a debt here. The live point differs on an overdrawn non-loan
      // account (`isLiabilityAccount` alone makes a debt there, so it lowers `gross`): `net`
      // agrees, `gross` steps where the two meet. Unresolved, since picking one rewrites history.
      for (const part of day.parts) {
        const cat = accountCat.get(part.accountId) ?? 'autre';
        net = net.plus(part.value);
        if (part.value.isNegative()) debts = debts.plus(part.value.abs());
        else assets = assets.plus(part.value);
        byCat[cat] = (byCat[cat] ?? new Decimal(0)).plus(part.value);
      }
      // Nothing priced and no balance yet. Not `net.lte(0)`, which would drop a genuinely negative net.
      if (assets.isZero() && debts.isZero()) continue;
      // The live point's ceiling, for the same reason: dropped rather than clamped.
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
        gross: toBig(assets.toFixed(2)),
        liabilities: toBig(debts.toFixed(2)),
        net: toBig(net.toFixed(2)),
        breakdown: toJson({
          reconstructed: true,
          byCat: byCatStr,
          quantities: { assumed: day.assumedQuantities, dated: day.datedQuantities },
          // The same block a live point writes: stored prices that do not reach back understate too.
          pricing: {
            unpricedHoldings: day.unpricedHoldings,
            asOf: day.oldestPriceUsed === null ? null : ymd(new Date(day.oldestPriceUsed)),
          },
        }),
      });
      // A walk from 1900 is 46 000 rows: one insert of them all exhausts the heap.
      if (rows.length === SNAPSHOT_WRITE_BATCH) await flush();
    }
    await flush();
    if (outOfRange > 0) {
      this.logger.warn(`${outOfRange} reconstructed points out of range for user ${userId}`);
    }
    return {
      points,
      rewritten: rewriteFrom ? dropTimes.filter((t) => t >= rewriteFrom.getTime()).length : 0,
      outOfRange,
      unpriced: await this.nameAssets(db, unpriced),
    };
  }
}
