import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Decimal } from 'decimal.js';
import postgres from '@prisma/orm-postgres/runtime';
import { transactionSearchText } from '@badlen/shared';
import { toBig } from '../prisma/columns';
import { contract, type Db } from '../prisma/db';
import { ValuationService } from '../accounts/valuation.service';
import { DashboardService } from '../accounts/dashboard.service';
import { SnapshotsService } from '../accounts/snapshots.service';
import { PositionsService } from '../positions/positions.service';
import type { EtfCompositionService } from '../integrations/etf-composition.service';
import type { PriceService } from '../integrations/price.service';
import type { EtfPriceService } from '../integrations/etf-price.service';
import { overWindow } from '../accounts/period-param';

/** `build` reaches the performance service only under a category filter, and none of these reads sends one. */
const unusedPerformance = null as never;

/**
 * What the heavy pages cost, measured against a real PostgreSQL rather than guessed.
 *
 * The three pages that do the most work per request (dashboard, positions, snapshots)
 * are run against a deliberately large but plausible self-hosted dataset, and both
 * numbers that matter are recorded: how many SQL statements each one sends, and how long
 * it takes. A query count is the only reliable way to catch a query repeated per row,
 * because such a query is fast on a small database and invisible in a wall clock.
 *
 * Skipped unless `LIVE_DB_URL` is set: it needs a database of its own that it is allowed
 * to fill. From the repository root, with a spare port and a container name of your own:
 *
 *   docker run -d --name badlen-db-perf -e POSTGRES_USER=pf -e POSTGRES_PASSWORD=pf \
 *     -e POSTGRES_DB=pf -p 55433:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://pf:pf@127.0.0.1:55433/pf?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma7 migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/common/page-cost.live.test.ts
 *
 *   docker rm -fv badlen-db-perf
 *
 * `LIVE_SCALE=2` doubles both the years of history and the number of lines held, which is
 * how the growth of each page was measured rather than extrapolated. The wall-clock
 * ceilings are only asserted at scale 1; above it, the run is a measurement.
 *
 * The ceilings asserted below are the measured cost with a wide margin, so the test
 * fails on a change of shape (a query per row, a loop that grew a dimension) and not on
 * the noise of the machine it runs on. The measured table is printed on every run.
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

/** Multiplier on the two dimensions that grow with time and with use. */
const SCALE = Math.max(1, Number(process.env.LIVE_SCALE ?? 1));

/**
 * The dataset. Sized after a reader who has used the product for years rather than after
 * a fixture: eight years of daily prices is what the nightly backfill actually stores for
 * a fund held since 2018, and it is the dimension every one of these pages multiplies by.
 */
const SHAPE = {
  accounts: 12,
  /** Securities held, each with its own price series. */
  assets: 24 * SCALE,
  /** Calendar days of price history for the long series. */
  longHistoryDays: 8 * 365 * SCALE,
  /** ...and for the four most recently bought lines. */
  shortHistoryDays: 200,
  tradesPerAsset: 12,
  transactions: 6000,
  /** Monthly balance points per cash/loan account. */
  balanceMonths: 96,
  /** Daily net-worth points already recorded. */
  snapshots: 3 * 365,
};

/** Fixed so a run is reproducible; the pages read it as any other day. */
const TODAY = new Date('2026-08-01T00:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const dayBefore = (n: number) => new Date(TODAY.getTime() - n * DAY_MS);

const ACCOUNT_TYPES = [
  'checking',
  'savings',
  'savings',
  'cto',
  'pea',
  'av',
  'crypto_wallet',
  'crowdlending',
  'real_estate',
  'loan',
  'per',
  'other',
];

interface Sent {
  query: string;
  ms: number;
}

interface Measure {
  page: string;
  queries: number;
  ms: number;
  /** Time the database spent, so the rest can be attributed to the work in JS. */
  sqlMs: number;
  /** Size of the JSON the page answers with, when it answers one. */
  bytes: number | null;
  slowest: Sent | null;
}

const measures: Measure[] = [];

/** Reported through stdout so the numbers survive whatever the reporter decides to hide. */
function report(rows: Measure[]): void {
  const lines = rows.flatMap((r) => [
    `  ${r.page.padEnd(26)} ${String(r.queries).padStart(3)} queries ${r.ms.toFixed(0).padStart(7)} ms total ${r.sqlMs.toFixed(0).padStart(7)} ms sql ${(r.bytes === null ? '-' : `${Math.round(r.bytes / 1024)} kB`).padStart(9)}`,
    `      slowest: ${r.slowest ? `${r.slowest.ms.toFixed(0)} ms  ${r.slowest.query.replace(/\s+/g, ' ').slice(0, 120)}` : 'none'}`,
  ]);
  process.stdout.write(`\nPage cost on the seeded dataset:\n${lines.join('\n')}\n`);
}

/** Where a statement keeps its SQL between the two hooks of the counter. */
const SENT_SQL = Symbol('page-cost');

describe.skipIf(!LIVE_DB_URL)('cost of the heavy pages', () => {
  let db: Db;
  let userId: string;
  /** SQL statements sent since the last reset, transaction bookkeeping excluded. */
  let queries: Sent[] = [];

  beforeAll(async () => {
    // `openDatabase` with a counter: the same options, plus a middleware that sees every
    // statement the client sends. A transaction is an activity of its own, never a
    // statement, so its BEGIN and COMMIT are not counted. The SQL text exists only once
    // the statement is lowered, so `beforeEncode` keeps it on the statement's context for
    // `activityEnded`, which has the latency.
    db = postgres({
      contract,
      url: LIVE_DB_URL!,
      verifyContractSignature: false,
      middleware: [
        {
          name: 'page-cost',
          beforeEncode(draft, ctx) {
            ctx.state(SENT_SQL).sql = draft.sql;
          },
          async activityEnded(activity, result, ctx) {
            if (activity.kind !== 'statement' || result.kind !== 'statement') return;
            queries.push({ query: String(ctx.state(SENT_SQL).sql), ms: result.latencyMs });
          },
        },
      ],
    });
    userId = await seed(db);
  }, 600_000);

  afterAll(async () => {
    report(measures);
    await db?.close();
  });

  /** Runs `fn` with a fresh counter and records what it cost. */
  async function measure<T>(page: string, fn: () => Promise<T>): Promise<T> {
    queries = [];
    const started = performance.now();
    const out = await fn();
    const ms = performance.now() - started;
    const sent = queries;
    measures.push({
      page,
      queries: sent.length,
      ms,
      sqlMs: sent.reduce((t, s) => t + s.ms, 0),
      bytes: out === undefined ? null : JSON.stringify(out).length,
      slowest: sent.reduce<Sent | null>((w, s) => (!w || s.ms > w.ms ? s : w), null),
    });
    return out;
  }

  it('the dashboard reads a fixed number of statements', async () => {
    const valuation = new ValuationService(db);
    const dashboard = new DashboardService(valuation, db, unusedPerformance);
    const out = await measure('GET /dashboard', () =>
      dashboard.build(userId, overWindow('1y'), null),
    );
    expect(out.accounts).toHaveLength(SHAPE.accounts);
    const last = measures.at(-1)!;
    // Accounts (+ their holdings, assets and last balance), the latest prices, the
    // snapshot series. A count that grows with the number of accounts or holdings is a
    // query per row and is what this ceiling exists to catch.
    expect(last.queries).toBeLessThanOrEqual(8);
    expect(last.ms).toBeLessThan(3_000 * SCALE);
  }, 120_000);

  it('the positions page reads a fixed number of statements', async () => {
    const positions = new PositionsService(db, {} as EtfCompositionService);
    const out = await measure('GET /positions', () => positions.computeForUser(userId));
    expect(out.positions).toHaveLength(SHAPE.assets);
    // The list of recent movements is the ninth: it is bounded by `take` and does not
    // grow with the portfolio, which is the property this ceiling is here to hold.
    expect(out.movements.length).toBeLessThanOrEqual(10);
    const last = measures.at(-1)!;
    expect(last.queries).toBeLessThanOrEqual(9);
    expect(last.ms).toBeLessThan(3_000 * SCALE);
  }, 120_000);

  it('a position detail reads a fixed number of statements', async () => {
    const positions = new PositionsService(db, {} as EtfCompositionService);
    const holding = await db.orm.public.Holding.where((h) => h.account.some({ userId })).first();
    if (!holding) throw new Error('The seeded reader holds no line.');
    const out = await measure('GET /positions/:id', () =>
      positions.getPosition(userId, holding.id),
    );
    expect(out.history.length).toBeGreaterThan(0);
    const last = measures.at(-1)!;
    expect(last.queries).toBeLessThanOrEqual(6);
    expect(last.ms).toBeLessThan(3_000 * SCALE);
  }, 120_000);

  it('recording a snapshot reads a fixed number of statements', async () => {
    const valuation = new ValuationService(db);
    const snapshots = new SnapshotsService(
      db,
      valuation,
      {} as PriceService,
      {} as EtfPriceService,
    );
    await measure('POST /snapshots/run', () => snapshots.runForUser(userId));
    const last = measures.at(-1)!;
    expect(last.queries).toBeLessThanOrEqual(8);
    expect(last.ms).toBeLessThan(3_000 * SCALE);
  }, 120_000);

  it('rebuilding the history reads a fixed number of statements', async () => {
    const valuation = new ValuationService(db);
    // The price sources are left out on purpose: this measures the reconstruction, which
    // is local work over what is already stored, not the network fetch in front of it.
    const snapshots = new SnapshotsService(
      db,
      valuation,
      {} as PriceService,
      {} as EtfPriceService,
    );
    const reconstruct = (
      snapshots as unknown as { reconstruct: (u: string) => Promise<{ points: number }> }
    ).reconstruct.bind(snapshots);
    const out = await measure('POST /snapshots/backfill', () => reconstruct(userId));
    expect(out.points).toBeGreaterThan(0);
    const last = measures.at(-1)!;
    // Two of these are the reader's lock and the read of the rows the walk drops.
    expect(last.queries).toBeLessThanOrEqual(12);
    expect(last.ms).toBeLessThan(20_000 * SCALE);
  }, 600_000);

  /**
   * What a correction costs, which is the price the decision on question 49 accepted.
   *
   * Correcting a balance dated three years back makes every stored point since that day
   * stale, so all of them are recomputed. The ceiling is the reconstruction's own, with
   * the same wide margin: what this measure exists to catch is a rewrite that grew a
   * dimension, not the noise of the machine it runs on.
   */
  it('rewriting the history from a corrected day stays bounded', async () => {
    const valuation = new ValuationService(db);
    const snapshots = new SnapshotsService(
      db,
      valuation,
      {} as PriceService,
      {} as EtfPriceService,
    );
    const from = dayBefore(3 * 365);
    const { before } = await db.orm.public.NetWorthSnapshot.where({ userId })
      .where((s) => s.date.gte(from))
      .aggregate((a) => ({ before: a.count() }));
    const out = await measure('rewrite from a corrected day', () =>
      snapshots.rewriteFrom(userId, from),
    );
    expect(out.rewritten).toBe(before);
    const last = measures.at(-1)!;
    expect(last.queries).toBeLessThanOrEqual(12);
    expect(last.ms).toBeLessThan(20_000 * SCALE);
  }, 600_000);

  /**
   * And what it does to the marks a rewritten point carried. A stored point records that
   * a source was down that day; the recomputation calls no source at all, it reads the
   * stored price history, so the mark is earned again rather than copied. A day the
   * history can price loses it, which is the only honest outcome; a day it still cannot
   * reach keeps it.
   */
  it('a rewritten point records the freshness of the recomputation, not of the day', async () => {
    const valuation = new ValuationService(db);
    const snapshots = new SnapshotsService(
      db,
      valuation,
      {} as PriceService,
      {} as EtfPriceService,
    );
    // A line the stored history cannot reach on the older of the two days: entered
    // three years ago by declaration, quoted only for the last four months. Every other
    // line of this dataset carries dated lots that begin exactly where its prices do,
    // so without this one there would be no day left where a mark is still true.
    const shortLived = await db.orm.public.Asset.create({
      userId,
      kind: 'etf',
      name: 'Tardif',
      ticker: 'LATE.PA',
    });
    const shortLivedAccount = await db.orm.public.Account.where({ userId, type: 'pea' }).first();
    if (!shortLivedAccount) throw new Error('The seeded reader has no PEA.');
    await db.orm.public.Holding.create({
      accountId: shortLivedAccount.id,
      assetId: shortLived.id,
      quantity: toBig('5.00000000'),
      entryDate: dayBefore(3 * 365),
    });
    await db.orm.public.PriceHistory.createAndCount(
      Array.from({ length: 120 }, (_, d) => ({
        assetId: shortLived.id,
        date: dayBefore(d),
        price: toBig('42.00000000'),
        currency: 'EUR',
      })),
    );

    // Two marked days, planted by hand as an outage would have left them: one the
    // stored prices cover for every line held, one they do not.
    const covered = dayBefore(100);
    const uncovered = dayBefore(2 * 365);
    for (const date of [covered, uncovered]) {
      await db.orm.public.NetWorthSnapshot.upsert({
        create: {
          userId,
          date,
          gross: toBig('1.00'),
          liabilities: toBig('0.00'),
          net: toBig('1.00'),
          breakdown: { pricing: { unpricedHoldings: 3, asOf: '2020-01-01' } },
        },
        update: { breakdown: { pricing: { unpricedHoldings: 3, asOf: '2020-01-01' } } },
        conflictOn: ['userId', 'date'],
      });
    }

    await snapshots.rewriteFrom(userId, uncovered);

    const read = async (date: Date) => {
      const row = await db.orm.public.NetWorthSnapshot.where({ userId, date }).first();
      const pricing = (row?.breakdown as { pricing?: { unpricedHoldings?: number } } | null)
        ?.pricing;
      return pricing?.unpricedHoldings ?? null;
    };
    const afterCovered = await read(covered);
    const afterUncovered = await read(uncovered);
    process.stdout.write(
      `\nOutage marks through a rewrite:\n` +
        `  day the stored prices cover      3 -> ${afterCovered}\n` +
        `  day they do not reach            3 -> ${afterUncovered}\n`,
    );
    // Recomputed from complete data: not an outage point any more, and saying it was
    // would be a new lie.
    expect(afterCovered).toBe(0);
    // The declared line is held that day and the stored prices do not reach it, so the
    // figure is understated by exactly that line and the point says so again.
    expect(afterUncovered).toBe(1);
  }, 600_000);

  // Last, because it empties the snapshot table the measures above read.
  it('rebuilding from nothing stays bounded', async () => {
    // The worst case of the reconstruction, and the one every reader meets exactly once:
    // the first backfill, where no date is already recorded, so every day of every price
    // series has to be valued. Dates already recorded are skipped early, which is why
    // the measure above is the cheap half of this one.
    await db.orm.public.NetWorthSnapshot.where({ userId }).deleteAndCount();
    const valuation = new ValuationService(db);
    const snapshots = new SnapshotsService(
      db,
      valuation,
      {} as PriceService,
      {} as EtfPriceService,
    );
    const reconstruct = (
      snapshots as unknown as { reconstruct: (u: string) => Promise<{ points: number }> }
    ).reconstruct.bind(snapshots);
    const out = await measure('backfill, empty history', () => reconstruct(userId));
    expect(out.points).toBeGreaterThan(SHAPE.longHistoryDays / 2);
    const last = measures.at(-1)!;
    // Eleven reads and deletes, then one write per batch of a thousand points.
    expect(last.queries).toBeLessThanOrEqual(11 + Math.ceil(out.points / 1_000));
    expect(last.ms).toBeLessThan(30_000 * SCALE);
  }, 600_000);
});

/** Wipes and refills the perf user, and returns its id. */
async function seed(db: Db): Promise<string> {
  await db.orm.public.User.where({ username: 'perf' }).deleteAndCount();
  const user = await db.orm.public.User.create({
    email: 'perf@example.test',
    username: 'perf',
    passwordHash: 'x',
  });

  const accounts = [];
  for (let i = 0; i < SHAPE.accounts; i++) {
    accounts.push(
      await db.orm.public.Account.create({
        userId: user.id,
        name: `Compte ${i + 1}`,
        type: ACCOUNT_TYPES[i % ACCOUNT_TYPES.length]!,
        institution: `Banque ${i % 4}`,
        openedAt: dayBefore(SHAPE.longHistoryDays),
        costBasis: i % 5 === 0 ? toBig('10000.00') : null,
      }),
    );
  }
  const investmentAccounts = accounts.filter((a) =>
    ['cto', 'pea', 'av', 'crypto_wallet', 'per'].includes(a.type),
  );
  const cashAccounts = accounts.filter((a) => ['checking', 'savings', 'loan'].includes(a.type));

  for (let i = 0; i < SHAPE.assets; i++) {
    const crypto = i % 6 === 0;
    const asset = await db.orm.public.Asset.create({
      userId: user.id,
      kind: crypto ? 'crypto' : i % 3 === 0 ? 'stock' : 'etf',
      name: `Titre ${i + 1}`,
      ticker: `TCK${i}`,
      isin: `FR00000000${String(i).padStart(2, '0')}`,
      coingeckoId: crypto ? `coin-${i}` : null,
      ter: crypto ? null : toBig('0.2200'),
    });
    const account = investmentAccounts[i % investmentAccounts.length]!;
    await db.orm.public.Holding.create({
      accountId: account.id,
      assetId: asset.id,
      quantity: toBig(new Decimal(10 + i).toFixed(8)),
      costBasis: toBig(new Decimal(1000 + i * 100).toFixed(2)),
      feesTotal: toBig('12.50'),
    });

    // Price history: one row per calendar day, which is what the backfill stores.
    const days = i % 6 === 5 ? SHAPE.shortHistoryDays : SHAPE.longHistoryDays;
    const rows = [];
    for (let d = days; d >= 0; d--) {
      rows.push({
        assetId: asset.id,
        date: dayBefore(d),
        price: toBig(new Decimal(50 + i).plus(new Decimal(d).mul('0.01')).toFixed(8)),
        currency: 'EUR',
      });
    }
    for (let c = 0; c < rows.length; c += 2000) {
      await db.orm.public.PriceHistory.createAndCount(rows.slice(c, c + 2000));
    }

    // Dated lots, spread over the holding period.
    const trades = [];
    for (let t = 0; t < SHAPE.tradesPerAsset; t++) {
      const d = days - Math.floor((t * days) / SHAPE.tradesPerAsset);
      trades.push({
        userId: user.id,
        accountId: account.id,
        assetId: asset.id,
        date: dayBefore(d),
        side: t % 5 === 4 ? 'sell' : 'buy',
        quantity: toBig('1.00000000'),
        unitPrice: toBig(new Decimal(50 + i).toFixed(8)),
        amount: toBig(new Decimal(50 + i).toFixed(2)),
        currency: 'EUR',
        source: 'manual',
      });
    }
    await db.orm.public.Trade.createAndCount(trades);
  }

  // Monthly balances on the cash and loan accounts.
  const balances = [];
  for (const account of cashAccounts) {
    for (let m = 0; m < SHAPE.balanceMonths; m++) {
      balances.push({
        accountId: account.id,
        date: dayBefore(m * 30),
        balance: toBig(new Decimal(5000).plus(m * 10).toFixed(2)),
        currency: 'EUR',
      });
    }
  }
  await db.orm.public.ManualBalance.createAndCount(balances, { onConflict: 'skip' });

  // Cash-flow operations, on the checking account.
  const checking = accounts.find((a) => a.type === 'checking')!;
  const txs = [];
  for (let i = 0; i < SHAPE.transactions; i++) {
    const label = `Operation ${i}`;
    txs.push({
      accountId: checking.id,
      date: dayBefore(i % (5 * 365)),
      amount: toBig(new Decimal(i % 2 === 0 ? -42.5 : 1500).toFixed(2)),
      label,
      searchText: transactionSearchText(label),
      type: i % 2 === 0 ? 'expense' : 'income',
      dedupHash: `perf-${i}`,
      source: 'manual',
    });
  }
  for (let c = 0; c < txs.length; c += 2000) {
    await db.orm.public.Transaction.createAndCount(txs.slice(c, c + 2000));
  }

  // Net-worth points already recorded.
  const snaps = [];
  for (let d = SHAPE.snapshots; d >= 0; d--) {
    snaps.push({
      userId: user.id,
      date: dayBefore(d),
      gross: toBig(new Decimal(200000).plus(d).toFixed(2)),
      liabilities: toBig('50000.00'),
      net: toBig(new Decimal(150000).plus(d).toFixed(2)),
      breakdown: { byCat: { placements: '120000.00', immobilier: '80000.00' } },
    });
  }
  await db.orm.public.NetWorthSnapshot.createAndCount(snaps, { onConflict: 'skip' });

  return user.id;
}
