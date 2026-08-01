import { describe, it, expect, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { ValuationService } from '../accounts/valuation.service';
import { DashboardService } from '../accounts/dashboard.service';
import { SnapshotsService } from '../accounts/snapshots.service';
import { PositionsService } from '../positions/positions.service';
import { fakePriceHistory } from './fake-prices';

/**
 * The guard for the cost of the three heavy pages: their statement count is a property
 * of the page, not of how much the reader owns.
 *
 * A query repeated per row is the defect this exists to catch, and it is the one a test
 * suite normally cannot see: on a fixture with two accounts, one statement per account
 * is two statements, fast and indistinguishable from the right shape. So each page is
 * run twice, once on a small portfolio and once on a portfolio twenty-five times bigger,
 * and the two statement counts must be equal. The measured wall-clock cost against a real
 * PostgreSQL is in page-cost.live.test.ts, which needs a database and is skipped here;
 * this one runs everywhere and holds the shape.
 */

/** How many statements each page is allowed to send, whatever the portfolio holds. */
const STATEMENTS = {
  // accounts + holdings, newest price date per asset, those price rows, snapshot series.
  dashboard: 4,
  // holdings + assets, price rows, first buy per asset, trades for realized gains.
  positions: 4,
  // the valuation's three reads, then the point written.
  snapshot: 4,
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
  const counted =
    <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
    (...args: A) => {
      statements++;
      return fn(...args);
    };

  const accounts = [];
  const holdings = [];
  const prices = [];
  for (let i = 0; i < size.accounts; i++) {
    const assetId = `asset-${i}`;
    const holding = {
      id: `holding-${i}`,
      assetId,
      accountId: `acc-${i}`,
      quantity: new Decimal('10'),
      costBasis: new Decimal('1000'),
      feesTotal: new Decimal('1.5'),
      asset: { name: `Titre ${i}`, ticker: `T${i}`, isin: null, kind: 'etf', ter: null },
    };
    const account = {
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
    };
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
  const snapshots = [];
  for (let s = 0; s < size.snapshots; s++) {
    snapshots.push({
      date: new Date(day('2026-01-01').getTime() + s * 86_400_000),
      net: new Decimal(1000 + s),
      gross: new Decimal(1000 + s),
      breakdown: { byCat: { placements: '1000.00' } },
    });
  }
  const trades = accounts.map((_, i) => ({
    assetId: `asset-${i}`,
    side: 'buy',
    quantity: new Decimal('10'),
    amount: new Decimal('1000'),
    date: day('2025-01-01'),
  }));

  const priceReads = fakePriceHistory(prices);
  const prisma = {
    account: { findMany: counted(async () => accounts) },
    holding: { findMany: counted(async () => holdings) },
    priceHistory: {
      groupBy: counted(priceReads.groupBy),
      findMany: counted(priceReads.findMany),
    },
    trade: {
      groupBy: counted(async () =>
        accounts.map((_, i) => ({ assetId: `asset-${i}`, _min: { date: day('2025-01-01') } })),
      ),
      findMany: counted(async () => trades),
    },
    netWorthSnapshot: {
      findMany: counted(async () => snapshots),
      upsert: counted(async () => ({})),
    },
  };
  return { prisma, statements: () => statements };
}

const SMALL: Size = { accounts: 1, pricesPerAsset: 2, snapshots: 2 };
const LARGE: Size = { accounts: 25, pricesPerAsset: 60, snapshots: 400 };

/** Runs one page on both sizes and returns what each cost. */
async function bothSizes(page: (prisma: unknown) => Promise<unknown>) {
  const small = portfolio(SMALL);
  await page(small.prisma);
  const large = portfolio(LARGE);
  await page(large.prisma);
  return { small: small.statements(), large: large.statements() };
}

describe('the heavy pages send a fixed number of statements', () => {
  it('le tableau de bord ne lit pas une ligne par compte', async () => {
    const cost = await bothSizes(async (prisma) => {
      const valuation = new ValuationService(prisma as never);
      await new DashboardService(valuation, prisma as never).build('u1', '1y', null);
    });
    expect(cost.small).toBe(STATEMENTS.dashboard);
    expect(cost.large).toBe(cost.small);
  });

  it('les positions ne lisent pas une ligne par titre', async () => {
    const cost = await bothSizes(async (prisma) => {
      await new PositionsService(prisma as never, {} as never).computeForUser('u1');
    });
    expect(cost.small).toBe(STATEMENTS.positions);
    expect(cost.large).toBe(cost.small);
  });

  it('l instantane du jour ne lit pas une ligne par compte', async () => {
    const cost = await bothSizes(async (prisma) => {
      const valuation = new ValuationService(prisma as never);
      await new SnapshotsService(prisma as never, valuation, {} as never, {} as never).runForUser(
        'u1',
      );
    });
    expect(cost.small).toBe(STATEMENTS.snapshot);
    expect(cost.large).toBe(cost.small);
  });

  it('le tableau de bord ne lit que le dernier cours de chaque titre', async () => {
    // The other half of the same cost: not how many statements, but how much each one
    // brings back. The valuation used to read every price ever stored to keep the first
    // row per asset; what it must ask for now is the newest date per asset and then
    // those rows alone.
    const { prisma } = portfolio({ accounts: 3, pricesPerAsset: 500, snapshots: 1 });
    const rows = vi.spyOn(prisma.priceHistory, 'findMany');
    await new ValuationService(prisma as never).computeForUser('u1');
    const returned = await rows.mock.results[0]!.value;
    expect((returned as unknown[]).length).toBe(3);
  });
});
