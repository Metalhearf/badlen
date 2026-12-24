import { describe, it, expect, vi } from 'vitest';
import { ValuationService } from '../accounts/valuation.service';
import { DashboardService } from '../accounts/dashboard.service';
import { SnapshotsService } from '../accounts/snapshots.service';
import { PositionsService } from '../positions/positions.service';
import { overWindow } from '../accounts/period-param';
import type { Db } from '../prisma/db';
import { emptyDatabase, type TestDatabase } from './test-db';

/** `build` reaches the performance service only under a category filter, and none of these reads sends one. */
const unusedPerformance = null as never;

/**
 * The guard for the cost of the three heavy pages, and of the rewrite a correction
 * triggers: their statement count is a property of the work, not of how much the reader
 * owns.
 *
 * A query repeated per row is the defect this exists to catch, and it is the one a test
 * suite normally cannot see: on a fixture with two accounts, one statement per account
 * is two statements, fast and indistinguishable from the right shape. So each one is
 * run twice, once on a small portfolio and once on a portfolio twenty-five times bigger,
 * and the two statement counts must be equal. The measured wall-clock cost against a real
 * PostgreSQL is in page-cost.live.test.ts, which needs a server and is skipped here; this
 * one runs everywhere and holds the count.
 *
 * What it does not hold: whether the walk inside the reconstruction reads each series once
 * or rescans it per date. Both send the same statements, and only a wall clock over years
 * of daily prices on a server tells them apart, which is what the live file is for.
 */

/** How many statements each page is allowed to send, whatever the portfolio holds. */
const STATEMENTS = {
  // accounts + holdings, the newest price of each asset, the dated lots that say what
  // each line is held in, snapshot series.
  dashboard: 4,
  // holdings + assets, price rows, the dated lots (one read answers the quantity per line,
  // its cost, the realized gain and the quantity at each drawn day), then the ten most
  // recent orders listed under the table. The realized gain is not a second walk of the
  // same table: one read answers all of it.
  positions: 4,
  // the valuation's three reads, then the point written.
  snapshot: 4,
  // the reader's lock, holdings, balances, the quote each line stands on at the corrected
  // day, the prices since, lots, the days to drop, the delete, then the rebuilt rows.
  rewrite: 9,
};

interface Size {
  accounts: number;
  /** Price rows stored per asset. */
  pricesPerAsset: number;
  snapshots: number;
}

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const DAY_MS = 86_400_000;

/**
 * A portfolio of `size.accounts` accounts, each holding one asset, with a price history
 * and a snapshot series. The returned `statements()` is every statement the services sent
 * since it was seeded.
 */
async function portfolio(size: Size) {
  const t = await emptyDatabase();
  await t.seed('User', [{ id: 'u1', email: 'u1@example.test', username: 'u1', passwordHash: 'x' }]);
  const ids = Array.from({ length: size.accounts }, (_, i) => i);
  await t.seed(
    'Account',
    ids.map((i) => ({
      id: `acc-${i}`,
      userId: 'u1',
      name: `Compte ${i}`,
      type: 'pea',
      createdAt: day('2020-01-01'),
    })),
  );
  await t.seed(
    'Asset',
    ids.map((i) => ({
      id: `asset-${i}`,
      userId: 'u1',
      name: `Titre ${i}`,
      ticker: `T${i}`,
      kind: 'etf',
      currency: 'EUR',
    })),
  );
  await t.seed(
    'Holding',
    ids.map((i) => ({
      id: `holding-${i}`,
      accountId: `acc-${i}`,
      assetId: `asset-${i}`,
      quantity: '10',
      costBasis: '1000',
      feesTotal: '1.5',
      createdAt: day('2020-01-01'),
    })),
  );
  // One dated balance per account, which the dashboard reads as the latest and the
  // reconstruction as a series.
  await t.seed(
    'ManualBalance',
    ids.map((i) => ({ accountId: `acc-${i}`, date: day('2026-01-01'), balance: '100' })),
  );
  // Written past the client in one statement: the rewrite's largest history is ten
  // thousand rows, which one insert each would spend most of the test's time on.
  await t.sql(
    `INSERT INTO "PriceHistory" (id, "assetId", date, price, currency)
     SELECT 'price-' || a || '-' || p, 'asset-' || a, $1::timestamp + p * interval '1 day', 100 + p, 'EUR'
     FROM generate_series(0, $2::int - 1) a, generate_series(0, $3::int - 1) p`,
    [day('2026-01-01'), size.accounts, size.pricesPerAsset],
  );
  await t.seed(
    'NetWorthSnapshot',
    Array.from({ length: size.snapshots }, (_, s) => ({
      userId: 'u1',
      date: new Date(day('2026-01-01').getTime() + s * DAY_MS),
      net: String(1000 + s),
      gross: String(1000 + s),
      liabilities: '0',
      breakdown: { byCat: { placements: '1000.00' } },
    })),
  );
  // Three readers share these rows: the realized-gain walk, which wants the amounts, the
  // recent-movements list, which wants the unit price and the two names, and the quantity
  // rule, which wants the account and the day. One lot of ten units per line, matching the
  // quantity stated on the holding, so the lot path is the one every page below walks and
  // the figures are the same either way.
  await t.seed(
    'Trade',
    ids.map((i) => ({
      userId: 'u1',
      accountId: `acc-${i}`,
      assetId: `asset-${i}`,
      side: 'buy',
      quantity: '10',
      unitPrice: '100',
      amount: '1000',
      date: day('2025-01-01'),
    })),
  );
  return t;
}

const SMALL: Size = { accounts: 1, pricesPerAsset: 2, snapshots: 2 };
const LARGE: Size = { accounts: 25, pricesPerAsset: 60, snapshots: 400 };

/** The same two sizes for the rewrite, whose dimension is the length of the history. */
const REWRITE_SMALL: Size = { accounts: 1, pricesPerAsset: 4, snapshots: 2 };
const REWRITE_LARGE: Size = { accounts: 25, pricesPerAsset: 400, snapshots: 2 };

/** Runs one page on both sizes and returns what each sent. */
async function bothSizes(page: (db: Db) => Promise<unknown>) {
  const small = await portfolio(SMALL);
  await page(small.db);
  const smallSent = [...small.statements()];
  const large = await portfolio(LARGE);
  await page(large.db);
  return { small: smallSent.length, large: large.statements().length };
}

describe('the heavy pages send a fixed number of statements', () => {
  it('the dashboard does not read one row per account', async () => {
    const cost = await bothSizes(async (db) => {
      const valuation = new ValuationService(db);
      await new DashboardService(valuation, db, unusedPerformance).build(
        'u1',
        overWindow('1y'),
        null,
      );
    });
    expect(cost.small).toBe(STATEMENTS.dashboard);
    expect(cost.large).toBe(cost.small);
  });

  it('the positions do not read one row per security', async () => {
    const cost = await bothSizes(async (db) => {
      await new PositionsService(db, {} as never).computeForUser('u1');
    });
    expect(cost.small).toBe(STATEMENTS.positions);
    expect(cost.large).toBe(cost.small);
  });

  it("the day's snapshot does not read one row per account", async () => {
    const cost = await bothSizes(async (db) => {
      const valuation = new ValuationService(db);
      await new SnapshotsService(db, valuation, {} as never, {} as never).runForUser('u1');
    });
    expect(cost.small).toBe(STATEMENTS.snapshot);
    expect(cost.large).toBe(cost.small);
  });

  // Not a page: the rewrite a corrected balance triggers, which walks the whole price
  // history rather than a page of it. Its statement count is the half of its cost that
  // survives without a database, and the half a fixture would hide, since a read per
  // date is instant on four dates.
  it('rewriting a corrected history does not read one row per day', async () => {
    const rewrite = async (db: Db) => {
      const valuation = new ValuationService(db);
      return new SnapshotsService(db, valuation, {} as never, {} as never).rewriteFrom(
        'u1',
        day('2026-01-01'),
      );
    };
    // Every seeded point is dated on or after the corrected day, so every point standing
    // afterwards is one the rewrite wrote.
    const points = async (t: TestDatabase) =>
      Number((await t.sql<{ n: string }>('SELECT count(*) AS n FROM "NetWorthSnapshot"'))[0]!.n);
    const small = await portfolio(REWRITE_SMALL);
    const smallOut = await rewrite(small.db);
    const smallSent = small.statements().length;
    const smallWritten = await points(small);
    const large = await portfolio(REWRITE_LARGE);
    const largeOut = await rewrite(large.db);

    expect(smallSent).toBe(STATEMENTS.rewrite);
    expect(large.statements().length).toBe(smallSent);
    // And it did the work rather than giving up early: the stale days were counted, and
    // a hundred times the price history rebuilt a hundred times the points, from the
    // same nine statements.
    expect(smallOut.rewritten).toBe(REWRITE_SMALL.snapshots);
    expect(largeOut.rewritten).toBe(REWRITE_LARGE.snapshots);
    expect(smallWritten).toBe(REWRITE_SMALL.pricesPerAsset);
    expect(await points(large)).toBe(REWRITE_LARGE.pricesPerAsset);
  });

  it('the dashboard reads only the last quote of each security', async () => {
    // The other half of the same cost: not how many statements, but how much each one
    // brings back. Reading every price ever stored to keep the first row per asset is
    // the shape to avoid: what the valuation asks for is the newest row per asset alone.
    const { db } = await portfolio({ accounts: 3, pricesPerAsset: 500, snapshots: 1 });
    const rows = vi.spyOn(db, 'query');
    try {
      await new ValuationService(db).computeForUser('u1');
      const returned = await rows.mock.results[0]!.value;
      expect((returned as unknown[]).length).toBe(3);
    } finally {
      rows.mockRestore();
    }
  });
});
