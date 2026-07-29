import { describe, it, expect } from 'vitest';
import { FeesService } from './fees.service';
import type { PositionsService } from '../positions/positions.service';
import type { PrismaService } from '../prisma/prisma.service';

// Minimal doubles: a positions result and a transactions query.
function makeService(positions: unknown[], txs: unknown[]) {
  const positionsService = {
    computeForUser: () => Promise.resolve({ positions }),
  } as unknown as PositionsService;
  const prisma = {
    transaction: { findMany: () => Promise.resolve(txs) },
  } as unknown as PrismaService;
  return new FeesService(prisma, positionsService);
}

const pos = (over: Record<string, unknown>) => ({
  id: 'h',
  accountId: 'a',
  name: 'Fund',
  accountName: 'PEA',
  accountType: 'pea',
  kind: 'etf',
  value: 10000,
  feesTotal: null,
  ter: null,
  ...over,
});

describe('FeesService', () => {
  it('sums per-line fees and transaction fees, split by account', async () => {
    const svc = makeService(
      [
        pos({ id: 'h1', accountId: 'a1', accountName: 'PEA', feesTotal: 120, value: 43000 }),
        pos({ id: 'h2', accountId: 'a2', accountName: 'CTO', feesTotal: 25, value: 8000 }),
      ],
      [
        {
          fee: '5',
          tax: '2',
          date: new Date('2024-03-01'),
          account: { id: 'a1', name: 'PEA', type: 'pea' },
        },
        {
          fee: null,
          tax: '3',
          date: new Date('2025-06-01'),
          account: { id: 'a3', name: 'Courant', type: 'checking' },
        },
      ],
    );
    const r = await svc.build('u');
    expect(r.holdingsFees).toBe(145);
    expect(r.transactionFees).toBe(10); // 5+2+3
    expect(r.totalPaid).toBe(155);
    // a1 = 120 holding + 7 tx = 127; sorted desc
    expect(r.byAccount[0]).toMatchObject({ accountId: 'a1', fees: 127 });
    expect(r.byYear).toEqual([
      { year: 2024, fees: 7 },
      { year: 2025, fees: 3 },
    ]);
  });

  it('computes a weighted TER, annual cost and projection', async () => {
    const svc = makeService(
      [pos({ id: 'h1', value: 10000, ter: 0.2 }), pos({ id: 'h2', value: 30000, ter: 0.1 })],
      [],
    );
    const r = await svc.build('u');
    // weighted TER = (10000*0.2 + 30000*0.1) / 40000 = 0.125, rounded to 0.13 for display
    expect(r.avgTer).toBe(0.13);
    expect(r.investedValue).toBe(40000);
    expect(r.projected.amount).toBe(1000); // 40000 * 0.125% * 20 (unrounded rate)
    expect(r.funds.find((f) => f.holdingId === 'h1')?.annualCost).toBe(20);
  });

  it('falls back to a default TER when none is set', async () => {
    const svc = makeService([pos({ value: 10000, ter: null })], []);
    const r = await svc.build('u');
    expect(r.avgTer).toBeNull();
    expect(r.projected.ter).toBe(0.2);
    expect(r.projected.amount).toBe(400); // 10000 * 0.2% * 20
  });
});
