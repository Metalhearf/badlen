import { describe, it, expect, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { AnalyticsService } from './analytics.service';

/**
 * Faux PrismaService: we only implement netWorthSnapshot.findMany, the sole
 * read the service touches. net is a Decimal like Prisma returns, breakdown is
 * the JSON object with a byCat map of category -> value string.
 */
function makeService(snapshots: unknown[]) {
  const prisma = {
    netWorthSnapshot: { findMany: vi.fn().mockResolvedValue(snapshots) },
  };
  return new AnalyticsService(prisma as never);
}

// Seven month-end snapshots crossing 10k then 50k, with a trough at 2025-05.
function fixtures() {
  const mk = (date: string, net: number, byCat: Record<string, number>) => ({
    date: new Date(`${date}T00:00:00.000Z`),
    net: new Decimal(net),
    breakdown: {
      byCat: Object.fromEntries(Object.entries(byCat).map(([k, v]) => [k, v.toFixed(2)])),
    },
  });
  return [
    mk('2025-01-31', 5000, { courant: 3000, livret: 2000 }),
    mk('2025-02-28', 12000, { courant: 4000, livret: 3000, investissement: 5000 }),
    mk('2025-03-31', 20000, { courant: 5000, livret: 3000, investissement: 10000, crypto: 2000 }),
    mk('2025-04-30', 55000, {
      courant: 10000,
      livret: 5000,
      investissement: 35000,
      crypto: 4000,
      crowdlending: 1000,
    }),
    mk('2025-05-31', 45000, {
      courant: 8000,
      livret: 5000,
      investissement: 28000,
      crypto: 3000,
      crowdlending: 1000,
    }),
    mk('2025-06-30', 60000, {
      courant: 10000,
      livret: 8000,
      investissement: 37000,
      crypto: 4000,
      crowdlending: 1000,
    }),
    mk('2025-07-31', 58000, {
      courant: 9000,
      livret: 8000,
      investissement: 36000,
      crypto: 4000,
      crowdlending: 1000,
    }),
  ];
}

describe('AnalyticsService.build', () => {
  it('samples one point per month with total/titres/liquidites', async () => {
    const svc = makeService(fixtures());
    const res = await svc.build('user-1');

    expect(res.rate).toBe(5);
    expect(res.series).toHaveLength(7);

    const first = res.series[0]!;
    expect(first.date).toBe('2025-01-31');
    expect(first.total).toBe(5000);
    expect(first.titres).toBe(0);
    expect(first.liquidites).toBe(5000);

    const apr = res.series[3]!;
    expect(apr.date).toBe('2025-04-30');
    expect(apr.total).toBe(55000);
    expect(apr.titres).toBe(40000); // investissement + crypto + crowdlending
    expect(apr.liquidites).toBe(15000); // courant + livret
  });

  it('reports allocation drift as percentages that sum to ~100', async () => {
    const svc = makeService(fixtures());
    const res = await svc.build('user-1');

    // All five categories appear somewhere in the series.
    expect(res.categories.map((c) => c.key)).toEqual([
      'courant',
      'livret',
      'investissement',
      'crypto',
      'crowdlending',
    ]);

    for (const point of res.drift) {
      const sum = Object.values(point.byCat).reduce((a, b) => a + (b ?? 0), 0);
      expect(sum).toBeGreaterThan(99.9);
      expect(sum).toBeLessThan(100.1);
    }

    // First month has only cash, so the split is 60 / 40.
    expect(res.drift[0]!.byCat.courant).toBeCloseTo(60, 2);
    expect(res.drift[0]!.byCat.livret).toBeCloseTo(40, 2);
  });

  it('computes drawdown from the running peak, deepest at the trough', async () => {
    const svc = makeService(fixtures());
    const res = await svc.build('user-1');

    // Peak 55000 at 2025-04, trough 45000 at 2025-05 -> -18.18%.
    const trough = res.drawdown.series.find((p) => p.date === '2025-05-31')!;
    expect(trough.dd).toBeCloseTo(-18.18, 1);
    expect(res.drawdown.max).toBe(Math.min(...res.drawdown.series.map((p) => p.dd)));
    expect(res.drawdown.max).toBeCloseTo(-18.18, 1);

    // Current is the last point: 58000 vs peak 60000 -> -3.33%.
    expect(res.drawdown.current).toBeCloseTo(-3.33, 1);
    expect(res.drawdown.current).toBe(res.drawdown.series[res.drawdown.series.length - 1]!.dd);
  });

  it('marks reached milestones and projects the rest into the future', async () => {
    const svc = makeService(fixtures());
    const res = await svc.build('user-1');

    const at = (threshold: number) => res.milestones.find((m) => m.threshold === threshold)!;

    // Reached thresholds carry a real YYYY-MM and no projection.
    expect(at(10000).reached).toBe('2025-02');
    expect(at(10000).projected).toBeNull();
    expect(at(50000).reached).toBe('2025-04');
    expect(at(50000).projected).toBeNull();

    // Unreached threshold: no reached date, a projected month past the latest data.
    const future = at(100000);
    expect(future.reached).toBeNull();
    expect(future.projected).toMatch(/^\d{4}-\d{2}$/);
    expect(future.projected! > '2025-07').toBe(true);
  });

  it('does not project when the rate is zero', async () => {
    const svc = makeService(fixtures());
    const res = await svc.build('user-1', 0);
    const future = res.milestones.find((m) => m.threshold === 100000)!;
    expect(future.reached).toBeNull();
    expect(future.projected).toBeNull();
  });
});
