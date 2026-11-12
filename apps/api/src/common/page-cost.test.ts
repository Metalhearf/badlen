import { describe, it, expect, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { ValuationService } from '../accounts/valuation.service';
import { DashboardService } from '../accounts/dashboard.service';
import { SnapshotsService } from '../accounts/snapshots.service';
import { PositionsService } from '../positions/positions.service';
import { fakePriceReads } from './fake-prices';
import { overWindow } from '../accounts/period-param';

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
 * PostgreSQL is in page-cost.live.test.ts, which needs a database and is skipped here;
 * this one runs everywhere and holds the count.
 *
 * What it does not hold, and what no test without a database can: whether the walk inside
 * the reconstruction reads each series once or rescans it per date. Both send the same
 * statements, and only a wall clock over years of daily prices tells them apart, which is
 * what the live file is for.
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

/**
 * A portfolio of `size.accounts` accounts, each holding one asset, with a price history
 * and a snapshot series. Every read is counted; the returned `statements()` is the total
 * number of statements the services asked for.
 */
function portfolio(size: Size) {
  let statements = 0;
  /** Rows the reconstruction wrote back, so a guard can tell work from a no-op. */
  let written = 0;
  const counted =
    <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
    (...args: A) => {
      statements++;
      return fn(...args);
    };

  const holdingRow = (i: number) => ({
    id: `holding-${i}`,
    accountId: `acc-${i}`,
    assetId: `asset-${i}`,
    quantity: new Decimal('10'),
    costBasis: new Decimal('1000'),
    feesTotal: new Decimal('1.5'),
    entryDate: null,
    createdAt: day('2020-01-01'),
    asset: { name: `Titre ${i}`, ticker: `T${i}`, isin: null, kind: 'etf', ter: null },
  });
  const accountRow = (i: number) => ({
    id: `acc-${i}`,
    name: `Compte ${i}`,
    type: 'pea',
    institution: null,
    costBasis: null,
    archivedAt: null,
    openedAt: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    createdAt: day('2020-01-01'),
    manualBalances: [{ balance: new Decimal('100'), date: day('2026-07-01') }],
  });

  const accounts: (ReturnType<typeof accountRow> & {
    holdings: ReturnType<typeof holdingRow>[];
  })[] = [];
  const holdings: (ReturnType<typeof holdingRow> & {
    account: ReturnType<typeof accountRow>;
  })[] = [];
  const prices: { assetId: string; price: Decimal; date: Date }[] = [];
  for (let i = 0; i < size.accounts; i++) {
    const assetId = `asset-${i}`;
    const holding = holdingRow(i);
    const account = accountRow(i);
    accounts.push({ ...account, holdings: [holding] });
    holdings.push({ ...holding, account });
    for (let p = 0; p < size.pricesPerAsset; p++) {
      prices.push({
        assetId,
        price: new Decimal(100 + p),
        date: new Date(day('2026-01-01').getTime() + p * 86_400_000),
      });
    }
  }
  // One dated balance per account, the shape the reconstruction reads them in: flat
  // rows carrying their account's type, not the nested list the dashboard asks for.
  const balances = accounts.map((a) => ({
    accountId: a.id,
    date: day('2026-01-01'),
    balance: new Decimal('100'),
    account: { type: a.type },
  }));
  let snapshots: {
    date: Date;
    net: Decimal;
    gross: Decimal;
    breakdown: { byCat: Record<string, string> };
  }[] = [];
  for (let s = 0; s < size.snapshots; s++) {
    snapshots.push({
      date: new Date(day('2026-01-01').getTime() + s * 86_400_000),
      net: new Decimal(1000 + s),
      gross: new Decimal(1000 + s),
      breakdown: { byCat: { placements: '1000.00' } },
    });
  }
  // Three readers share this row: the realized-gain walk, which wants the amounts, the
  // recent-movements list, which wants the unit price and the two names, and the quantity
  // rule, which wants the account and the day. One lot of ten units per line, matching the
  // quantity stated on the holding, so the lot path is the one every page below walks and
  // the figures are the same either way.
  const trades = accounts.map((_, i) => ({
    accountId: `acc-${i}`,
    assetId: `asset-${i}`,
    side: 'buy',
    quantity: new Decimal('10'),
    unitPrice: new Decimal('100'),
    amount: new Decimal('1000'),
    securityName: null,
    asset: { name: `Asset ${i}` },
    account: { name: `Compte ${i}` },
    date: day('2025-01-01'),
  }));

  const prisma = {
    $executeRaw: counted(async () => 0),
    $transaction: (fn: (tx: unknown) => unknown) => fn(prisma),
    account: { findMany: counted(async () => accounts) },
    holding: { findMany: counted(async () => holdings) },
    manualBalance: { findMany: counted(async () => balances) },
    // The rebuilt history reads the series itself; the valuation and the positions ask
    // the two bounded statements of fake-prices.ts.
    priceHistory: { findMany: counted(async () => prices) },
    $queryRaw: counted(fakePriceReads(prices)),
    // No `groupBy`: the positions page reads the lots themselves rather than aggregating
    // the earliest buy per asset, because it needs the quantity at each drawn day.
    trade: { findMany: counted(async () => trades) },
    netWorthSnapshot: {
      findMany: counted(async () => snapshots),
      upsert: counted(async () => ({})),
      // The delete really empties the list, so the days it removed are walked again on
      // the read that follows rather than skipped as already recorded.
      deleteMany: counted(async () => {
        const count = snapshots.length;
        snapshots = [];
        return { count };
      }),
      createMany: counted(async ({ data }: { data: unknown[] }) => {
        written += data.length;
        return { count: data.length };
      }),
    },
  };
  return { prisma, statements: () => statements, written: () => written };
}

const SMALL: Size = { accounts: 1, pricesPerAsset: 2, snapshots: 2 };
const LARGE: Size = { accounts: 25, pricesPerAsset: 60, snapshots: 400 };

/** The same two sizes for the rewrite, whose dimension is the length of the history. */
const REWRITE_SMALL: Size = { accounts: 1, pricesPerAsset: 4, snapshots: 2 };
const REWRITE_LARGE: Size = { accounts: 25, pricesPerAsset: 400, snapshots: 2 };

/** Runs one page on both sizes and returns what each cost. */
async function bothSizes(page: (prisma: unknown) => Promise<unknown>) {
  const small = portfolio(SMALL);
  await page(small.prisma);
  const large = portfolio(LARGE);
  await page(large.prisma);
  return { small: small.statements(), large: large.statements() };
}

describe('the heavy pages send a fixed number of statements', () => {
  it('the dashboard does not read one row per account', async () => {
    const cost = await bothSizes(async (prisma) => {
      const valuation = new ValuationService(prisma as never);
      await new DashboardService(valuation, prisma as never, unusedPerformance).build(
        'u1',
        overWindow('1y'),
        null,
      );
    });
    expect(cost.small).toBe(STATEMENTS.dashboard);
    expect(cost.large).toBe(cost.small);
  });

  it('the positions do not read one row per security', async () => {
    const cost = await bothSizes(async (prisma) => {
      await new PositionsService(prisma as never, {} as never).computeForUser('u1');
    });
    expect(cost.small).toBe(STATEMENTS.positions);
    expect(cost.large).toBe(cost.small);
  });

  it("the day's snapshot does not read one row per account", async () => {
    const cost = await bothSizes(async (prisma) => {
      const valuation = new ValuationService(prisma as never);
      await new SnapshotsService(prisma as never, valuation, {} as never, {} as never).runForUser(
        'u1',
      );
    });
    expect(cost.small).toBe(STATEMENTS.snapshot);
    expect(cost.large).toBe(cost.small);
  });

  // Not a page: the rewrite a corrected balance triggers, which walks the whole price
  // history rather than a page of it. Its statement count is the half of its cost that
  // survives without a database, and the half a fixture would hide, since a read per
  // date is instant on four dates.
  it('rewriting a corrected history does not read one row per day', async () => {
    const rewrite = async (prisma: unknown) => {
      const valuation = new ValuationService(prisma as never);
      return new SnapshotsService(prisma as never, valuation, {} as never, {} as never).rewriteFrom(
        'u1',
        day('2026-01-01'),
      );
    };
    const small = portfolio(REWRITE_SMALL);
    const smallOut = await rewrite(small.prisma);
    const large = portfolio(REWRITE_LARGE);
    const largeOut = await rewrite(large.prisma);

    expect(small.statements()).toBe(STATEMENTS.rewrite);
    expect(large.statements()).toBe(small.statements());
    // And it did the work rather than giving up early: the stale days were counted, and
    // a hundred times the price history rebuilt a hundred times the points, from the
    // same nine statements.
    expect(smallOut.rewritten).toBe(REWRITE_SMALL.snapshots);
    expect(largeOut.rewritten).toBe(REWRITE_LARGE.snapshots);
    expect(small.written()).toBe(REWRITE_SMALL.pricesPerAsset);
    expect(large.written()).toBe(REWRITE_LARGE.pricesPerAsset);
  });

  it('the dashboard reads only the last quote of each security', async () => {
    // The other half of the same cost: not how many statements, but how much each one
    // brings back. Reading every price ever stored to keep the first row per asset is
    // the shape to avoid: what the valuation asks for is the newest row per asset alone.
    const { prisma } = portfolio({ accounts: 3, pricesPerAsset: 500, snapshots: 1 });
    const rows = vi.spyOn(prisma, '$queryRaw');
    await new ValuationService(prisma as never).computeForUser('u1');
    const returned = await rows.mock.results[0]!.value;
    expect((returned as unknown[]).length).toBe(3);
  });
});
