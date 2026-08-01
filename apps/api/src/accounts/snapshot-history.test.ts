import { describe, it, expect, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Decimal } from 'decimal.js';
import { readSnapshotPricing, seriesGapOf } from './snapshot-pricing';
import { DashboardService } from './dashboard.service';
import { AnalyticsService } from '../analytics/analytics.service';

/**
 * The freshness a stored point recorded is read back before its figure is drawn.
 *
 * `SnapshotsService.runForUser` has written the valuation freshness of the day into
 * every point it takes since the price-freshness work: a line with no known price
 * weighs zero, so a point taken while Yahoo or CoinGecko was down is understated for
 * good and no later refresh goes back to fix a past day. The record existed and
 * nothing read it, so every curve drawn from the history showed the hole a source
 * left exactly as it shows a real drop, and the volatility, the Sharpe and the
 * drawdown were computed on a fall that never happened.
 *
 * The last part of this file is the guard for the reader added tomorrow: every read
 * of `netWorthSnapshot` in the sources has to state what it does with the recorded
 * freshness, so a new page cannot draw the history and stay silent about it.
 */

const day = (date: string) => new Date(`${date}T00:00:00.000Z`);

/** A stored row as Prisma hands it back, with the breakdown a live point writes. */
function point(date: string, net: number, unpriced: number | null, asOf = '2026-03-01') {
  return {
    date: day(date),
    net: new Decimal(net),
    gross: new Decimal(net),
    liabilities: new Decimal(0),
    breakdown: {
      byCat: { investissement: net.toFixed(2) },
      ...(unpriced === null
        ? {}
        : { pricing: { pricedHoldings: 4 - unpriced, unpricedHoldings: unpriced, asOf } }),
    },
  };
}

describe('readSnapshotPricing', () => {
  it('reads what a live point recorded', () => {
    expect(readSnapshotPricing(point('2026-03-02', 100, 2).breakdown)).toEqual({
      unpricedHoldings: 2,
      asOf: '2026-03-01',
      recorded: true,
    });
  });

  it('does not report a point written before the record as complete', () => {
    // The distinction the whole module rests on: an old row and a reconstructed
    // one carry no freshness, and unknown is not the same as nothing missing.
    for (const breakdown of [
      null,
      undefined,
      {},
      { byCat: { courant: '10.00' } },
      { reconstructed: true, byCat: {} },
      [{ pricing: { unpricedHoldings: 3 } }],
      { pricing: 'none' },
      { pricing: { unpricedHoldings: 'two' } },
      { pricing: { unpricedHoldings: Number.NaN } },
    ]) {
      expect(
        readSnapshotPricing(breakdown).recorded,
        JSON.stringify(breakdown) ?? 'undefined',
      ).toBe(false);
    }
  });

  it('keeps a recorded zero apart from an absent record', () => {
    const complete = readSnapshotPricing({ pricing: { unpricedHoldings: 0, asOf: '2026-02-27' } });
    expect(complete).toEqual({ unpricedHoldings: 0, asOf: '2026-02-27', recorded: true });
  });
});

describe('seriesGapOf', () => {
  it('says nothing when every drawn point was complete', () => {
    expect(seriesGapOf([])).toBeNull();
    expect(
      seriesGapOf([
        { date: '2026-03-01', breakdown: point('2026-03-01', 10, 0).breakdown },
        { date: '2026-03-02', breakdown: point('2026-03-02', 11, 0).breakdown },
      ]),
    ).toBeNull();
  });

  it('counts the incomplete points and names the stretch they span', () => {
    const gap = seriesGapOf([
      { date: '2026-03-01', breakdown: point('2026-03-01', 10, 0).breakdown },
      { date: '2026-03-02', breakdown: point('2026-03-02', 4, 3).breakdown },
      { date: '2026-03-03', breakdown: point('2026-03-03', 4, 1).breakdown },
      { date: '2026-03-04', breakdown: point('2026-03-04', 11, 0).breakdown },
    ]);
    expect(gap).toEqual({ incompletePoints: 2, firstDate: '2026-03-02', lastDate: '2026-03-03' });
  });

  it('leaves the points that carry no record out of the count', () => {
    // Flagging them would put a permanent caveat under every chart of every install
    // that predates the record, which is the surest way to make it unreadable.
    expect(
      seriesGapOf([
        { date: '2020-01-01', breakdown: { reconstructed: true, byCat: {} } },
        { date: '2020-01-02', breakdown: null },
      ]),
    ).toBeNull();
  });
});

function makeDashboard(snapshots: unknown[]) {
  const valuation = {
    computeForUser: vi.fn().mockResolvedValue({
      netWorth: { gross: '100.00', liabilities: '0.00', net: '100.00' },
      allocation: [],
      accounts: [],
      pricing: { pricedHoldings: 4, unpricedHoldings: 0, asOf: '2026-03-04' },
    }),
  };
  const prisma = { netWorthSnapshot: { findMany: vi.fn().mockResolvedValue(snapshots) } };
  return new DashboardService(valuation as never, prisma as never);
}

describe('the dashboard curve says which of its points were understated', () => {
  it('names them, over the window on screen', async () => {
    vi.setSystemTime(day('2026-03-05'));
    const svc = makeDashboard([
      point('2026-03-01', 100, 0),
      point('2026-03-02', 60, 2),
      point('2026-03-03', 100, 0),
    ]);
    const res = await svc.build('u1', 'all', null);
    expect(res.seriesGap).toEqual({
      incompletePoints: 1,
      firstDate: '2026-03-02',
      lastDate: '2026-03-02',
    });
    vi.useRealTimers();
  });

  it('is silent when the drawn points were all complete', async () => {
    const svc = makeDashboard([point('2026-03-01', 100, 0), point('2026-03-02', 101, 0)]);
    expect((await svc.build('u1', 'all', null)).seriesGap).toBeNull();
  });

  it('ignores a hole that fell outside the selected window', async () => {
    // The note sits next to the curve, so it has to describe the curve: an outage
    // two years ago says nothing about the month on screen.
    vi.setSystemTime(day('2026-03-05'));
    const svc = makeDashboard([
      point('2024-01-10', 40, 3),
      point('2026-03-01', 100, 0),
      point('2026-03-04', 101, 0),
    ]);
    expect((await svc.build('u1', '1m', null)).seriesGap).toBeNull();
    expect((await svc.build('u1', 'all', null)).seriesGap).toEqual({
      incompletePoints: 1,
      firstDate: '2024-01-10',
      lastDate: '2024-01-10',
    });
    vi.useRealTimers();
  });
});

describe('the analytics pages say which of their month ends were understated', () => {
  const svcOf = (snapshots: unknown[]) =>
    new AnalyticsService({
      netWorthSnapshot: { findMany: vi.fn().mockResolvedValue(snapshots) },
      trade: { findMany: vi.fn().mockResolvedValue([]) },
      transaction: { findMany: vi.fn().mockResolvedValue([]) },
      holding: { findMany: vi.fn().mockResolvedValue([]) },
    } as never);

  it('reports the sampled month ends taken while a price was missing', async () => {
    const svc = svcOf([
      point('2026-01-31', 1000, 0),
      point('2026-02-28', 400, 2),
      point('2026-03-31', 1100, 0),
    ]);
    expect((await svc.build('u1')).seriesGap).toEqual({
      incompletePoints: 1,
      firstDate: '2026-02-28',
      lastDate: '2026-02-28',
    });
    expect((await svc.performance('u1')).seriesGap).toEqual({
      incompletePoints: 1,
      firstDate: '2026-02-28',
      lastDate: '2026-02-28',
    });
  });

  it('counts only the points the charts actually draw', async () => {
    // Both pages keep the last point of each month. A source down mid-month costs
    // nothing here; the same source down on the last day of the month costs two
    // months of return, which is exactly the case worth naming.
    const svc = svcOf([
      point('2026-01-05', 300, 4),
      point('2026-01-31', 1000, 0),
      point('2026-02-28', 1100, 0),
    ]);
    expect((await svc.build('u1')).seriesGap).toBeNull();
    expect((await svc.performance('u1')).seriesGap).toBeNull();
  });

  it('stays silent on a history written before the record existed', async () => {
    const svc = svcOf([point('2026-01-31', 1000, null), point('2026-02-28', 400, null)]);
    expect((await svc.build('u1')).seriesGap).toBeNull();
  });
});

/**
 * Every read of the stored history, and what it does with the freshness each point
 * recorded. Compared to the sources, so a page added tomorrow cannot draw the
 * history without stating its answer.
 */
type Handling =
  /** Answers a `seriesGap` block naming the drawn points that were understated. */
  | 'series-gap'
  /** Reads no figure that a missing price could understate. */
  | 'no-figure'
  /** Moves the stored breakdown whole, so the record survives the trip. */
  | 'carried'
  /** Draws an understated figure and does not say so, with the reason it is left. */
  | 'debt';

interface ReaderDecision {
  file: string;
  handling: Handling;
  why: string;
}

const SNAPSHOT_READERS: ReaderDecision[] = [
  {
    file: 'accounts/dashboard.service.ts',
    handling: 'series-gap',
    why: 'the net-worth curve and its change pill are drawn from these points, over the visible window',
  },
  {
    file: 'analytics/analytics.service.ts',
    handling: 'series-gap',
    why: 'both the evolution charts and every chained return rest on the sampled month ends',
  },
  {
    file: 'accounts/snapshots.service.ts',
    handling: 'no-figure',
    why: 'reads the dates already recorded to avoid overwriting them; shows no figure to anyone',
  },
  {
    file: 'achievements/achievements.service.ts',
    handling: 'no-figure',
    why: 'aggregates a count and a maximum to unlock a badge, and a badge is never a total to report',
  },
  {
    file: 'data-io/data-io.service.ts',
    handling: 'carried',
    why: 'export and restore copy the whole breakdown, so a restored point still says what it rested on',
  },
  {
    file: 'demo/demo-seed.service.ts',
    handling: 'no-figure',
    why: 'writes the frozen sample history; demo users are excluded from live valuation anyway',
  },
  {
    file: 'insights/insights.service.ts',
    handling: 'debt',
    why: 'the year-change card would need every breakdown loaded for one sentence; measured cost first, question 66',
  },
];

/** Source files (tests excluded) that touch the stored net-worth history. */
function filesReadingSnapshots(): string[] {
  const root = join(__dirname, '..');
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'generated' && entry.name !== 'node_modules') walk(full);
      } else if (entry.name.endsWith('.ts') && !entry.name.includes('.test.')) {
        if (/\bnetWorthSnapshot\s*\./.test(readFileSync(full, 'utf8'))) {
          found.push(full.slice(root.length + 1));
        }
      }
    }
  };
  walk(root);
  return found.sort();
}

describe('every reader of the stored history has a stated answer on its freshness', () => {
  it('finds the readers it claims to watch', () => {
    // A scanner that matches nothing passes every assertion below in silence.
    expect(filesReadingSnapshots().length).toBeGreaterThanOrEqual(5);
  });

  it('has one decision per file that reads the history', () => {
    expect(filesReadingSnapshots()).toEqual(SNAPSHOT_READERS.map((r) => r.file).sort());
  });

  it('gives a reason with every decision', () => {
    for (const r of SNAPSHOT_READERS) expect(r.why.length, r.file).toBeGreaterThan(20);
  });
});
