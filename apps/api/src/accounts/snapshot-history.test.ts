import { describe, it, expect, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Decimal } from 'decimal.js';
import {
  readSnapshotPricing,
  readSnapshotQuantities,
  seriesAssumptionOf,
  seriesGapOf,
} from './snapshot-pricing';
import { DashboardService } from './dashboard.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { fakePriceHistory } from '../common/fake-prices';

/** `build` reaches the performance service only under a category filter, and none of these reads sends one. */
const unusedPerformance = null as never;

/**
 * The freshness a stored point recorded is read back before its figure is drawn.
 *
 * `SnapshotsService.runForUser` writes the valuation freshness of the day into every
 * point it takes: a line with no known price weighs zero, so a point taken while Yahoo
 * or CoinGecko was down is understated for good and no later refresh goes back to fix a
 * past day. A record nothing reads leaves every curve drawn from the history showing the
 * hole a source left exactly as it shows a real drop, with the volatility, the Sharpe
 * and the drawdown computed on a fall that never happened.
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

/** A stored row as the reconstruction writes it: a past price, and a quantity that
 *  comes from dated lots (`dated`) or from what is held today (`assumed`). */
function rebuilt(date: string, net: number, assumed: number, dated = 0) {
  return {
    date: day(date),
    net: new Decimal(net),
    gross: new Decimal(net),
    liabilities: new Decimal(0),
    breakdown: {
      reconstructed: true,
      byCat: { investissement: net.toFixed(2) },
      quantities: { assumed, dated },
    },
  };
}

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
  const prisma = {
    netWorthSnapshot: { findMany: vi.fn().mockResolvedValue(snapshots) },
    trade: { findMany: vi.fn().mockResolvedValue([]) },
  };
  return new DashboardService(valuation as never, prisma as never, unusedPerformance);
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
      // The milestone ladder reads the reader's own rung off the preferences blob.
      user: { findUnique: vi.fn().mockResolvedValue({ preferences: null }) },
      // No held line at all here, so the rule that decides which lines the money-in
      // describes has nothing to ask about: an empty book, answered emptily.
      priceHistory: fakePriceHistory([]),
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
 * The count says how many points of a curve are understated; it cannot say which. A
 * sentence has no way to point at a day, so the drawing has to, and the drawing needs
 * the answer on every point it receives.
 */
describe('each drawn point says whether its own figure was complete', () => {
  it('marks the point of the outage and only that one, on the dashboard curve', async () => {
    vi.setSystemTime(day('2026-03-05'));
    const svc = makeDashboard([
      point('2026-03-01', 100, 0),
      point('2026-03-02', 60, 2),
      point('2026-03-03', 100, 0),
    ]);
    const res = await svc.build('u1', 'all', null);
    expect(res.series.map((s) => [s.date, s.incomplete])).toEqual([
      ['2026-03-01', false],
      ['2026-03-02', true],
      ['2026-03-03', false],
    ]);
    vi.useRealTimers();
  });

  it('marks it on a filtered category too, whose curve is the one on screen', async () => {
    vi.setSystemTime(day('2026-03-05'));
    const svc = makeDashboard([point('2026-03-01', 100, 0), point('2026-03-02', 60, 2)]);
    const res = await svc.build('u1', 'all', ['investissement']);
    expect(res.series.map((s) => s.incomplete)).toEqual([false, true]);
    vi.useRealTimers();
  });

  it('leaves a point that recorded nothing unmarked, like the count does', async () => {
    // Unknown is not incomplete. Marking every point of every install that predates
    // the record would make the mark mean nothing at all.
    vi.setSystemTime(day('2026-03-05'));
    const svc = makeDashboard([
      point('2026-03-01', 100, null),
      { ...rebuilt('2026-03-02', 90, 1) },
    ]);
    const res = await svc.build('u1', 'all', null);
    expect(res.series.map((s) => s.incomplete)).toEqual([false, false]);
    vi.useRealTimers();
  });

  it('marks the sampled month ends of the evolution page', async () => {
    const svc = new AnalyticsService({
      netWorthSnapshot: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            point('2026-01-31', 1000, 0),
            point('2026-02-28', 400, 2),
            point('2026-03-31', 1100, 0),
          ]),
      },
      trade: { findMany: vi.fn().mockResolvedValue([]) },
      transaction: { findMany: vi.fn().mockResolvedValue([]) },
      holding: { findMany: vi.fn().mockResolvedValue([]) },
      // The milestone ladder reads the reader's own rung off the preferences blob.
      user: { findUnique: vi.fn().mockResolvedValue({ preferences: null }) },
      // No held line at all here, so the rule that decides which lines the money-in
      // describes has nothing to ask about: an empty book, answered emptily.
      priceHistory: fakePriceHistory([]),
    } as never);
    const res = await svc.build('u1');
    expect(res.series.map((s) => [s.date, s.incomplete])).toEqual([
      ['2026-01-31', false],
      ['2026-02-28', true],
      ['2026-03-31', false],
    ]);
  });
});

describe('readSnapshotQuantities', () => {
  it('reads what a reconstructed point recorded', () => {
    expect(readSnapshotQuantities(rebuilt('2019-06-28', 4000, 2, 1).breakdown)).toEqual({
      reconstructed: true,
      assumedLines: 2,
      datedLines: 1,
      recorded: true,
    });
  });

  it('says nothing of a live point, whose quantities are the ones held today', () => {
    const q = readSnapshotQuantities(point('2026-03-02', 100, 0).breakdown);
    expect(q.reconstructed).toBe(false);
    expect(q.assumedLines).toBe(0);
  });

  it('keeps a reconstruction from real lots apart from one on today s quantity', () => {
    expect(readSnapshotQuantities(rebuilt('2019-06-28', 4000, 0, 3).breakdown).assumedLines).toBe(
      0,
    );
  });

  it('tolerates every older and broken shape', () => {
    for (const breakdown of [
      null,
      undefined,
      {},
      { reconstructed: true, byCat: {} },
      { reconstructed: true, quantities: 'none' },
      { reconstructed: true, quantities: { assumed: 'two' } },
      { reconstructed: true, quantities: { assumed: Number.NaN } },
      [{ quantities: { assumed: 2 } }],
    ]) {
      expect(
        readSnapshotQuantities(breakdown).recorded,
        JSON.stringify(breakdown) ?? 'undefined',
      ).toBe(false);
    }
  });
});

describe('seriesAssumptionOf', () => {
  it('says nothing about a history that was really held', () => {
    expect(seriesAssumptionOf([])).toBeNull();
    // Live points, and a reconstruction whose quantities came from dated lots.
    expect(
      seriesAssumptionOf([
        { date: '2019-06-28', breakdown: rebuilt('2019-06-28', 4000, 0, 2).breakdown },
        { date: '2026-03-01', breakdown: point('2026-03-01', 10, 0).breakdown },
      ]),
    ).toBeNull();
  });

  it('counts the rebuilt points and names the stretch they span', () => {
    expect(
      seriesAssumptionOf([
        { date: '2019-06-28', breakdown: rebuilt('2019-06-28', 4000, 1).breakdown },
        { date: '2019-07-31', breakdown: rebuilt('2019-07-31', 4200, 1).breakdown },
        { date: '2026-03-01', breakdown: point('2026-03-01', 9000, 0).breakdown },
      ]),
    ).toEqual({ assumedPoints: 2, firstDate: '2019-06-28', lastDate: '2019-07-31' });
  });

  it('counts a reconstructed point that recorded nothing, unlike the freshness', () => {
    // The two unknowns are not the same. An unrecorded live point is one of
    // thousands, most of them fine; an unrecorded reconstructed point can only come
    // from the one path that has always used today s quantity for want of a lot. And
    // the nightly run rewrites every reconstructed point, so the unknown clears.
    const old = { date: '2020-01-01', breakdown: { reconstructed: true, byCat: {} } };
    expect(seriesAssumptionOf([old])).toEqual({
      assumedPoints: 1,
      firstDate: '2020-01-01',
      lastDate: '2020-01-01',
    });
    expect(seriesGapOf([old])).toBeNull();
  });

  it('leaves a live point that recorded nothing alone', () => {
    expect(seriesAssumptionOf([{ date: '2024-01-01', breakdown: { byCat: {} } }])).toBeNull();
  });
});

describe('the dashboard curve says which of its points were never held', () => {
  it('names them, and the change pill they feed is measured on them', async () => {
    // The cost, on the case every hand-typed install is in: 10 units bought last
    // month, price history back a year, no dated lot. The reconstruction values
    // today s 10 units at the price of each past day, so the curve starts a year
    // ago at 500 and the pill reads +100 % on a portfolio that was empty.
    vi.setSystemTime(day('2026-03-05'));
    const svc = makeDashboard([
      rebuilt('2025-03-10', 500, 1),
      rebuilt('2026-02-10', 900, 1),
      point('2026-03-04', 1000, 0),
    ]);
    const res = await svc.build('u1', '1y', null);
    expect(res.change?.pct).toBe(100);
    expect(res.seriesAssumption).toEqual({
      assumedPoints: 2,
      firstDate: '2025-03-10',
      lastDate: '2026-02-10',
    });
    // And the freshness has nothing to say about it: every price was there.
    expect(res.seriesGap).toBeNull();
    vi.useRealTimers();
  });

  it('is silent when the window on screen holds no rebuilt point', async () => {
    vi.setSystemTime(day('2026-03-05'));
    const svc = makeDashboard([
      rebuilt('2025-03-10', 500, 1),
      point('2026-03-01', 990, 0),
      point('2026-03-04', 1000, 0),
    ]);
    expect((await svc.build('u1', '1m', null)).seriesAssumption).toBeNull();
    expect((await svc.build('u1', 'all', null)).seriesAssumption).not.toBeNull();
    vi.useRealTimers();
  });
});

describe('the analytics pages say which of their month ends were never held', () => {
  const svcOf = (snapshots: unknown[]) =>
    new AnalyticsService({
      netWorthSnapshot: { findMany: vi.fn().mockResolvedValue(snapshots) },
      trade: { findMany: vi.fn().mockResolvedValue([]) },
      transaction: { findMany: vi.fn().mockResolvedValue([]) },
      holding: { findMany: vi.fn().mockResolvedValue([]) },
      // The milestone ladder reads the reader's own rung off the preferences blob.
      user: { findUnique: vi.fn().mockResolvedValue({ preferences: null }) },
      // No held line at all here, so the rule that decides which lines the money-in
      // describes has nothing to ask about: an empty book, answered emptily.
      priceHistory: fakePriceHistory([]),
    } as never);

  it('reports the sampled month ends rebuilt at today s quantity', async () => {
    const svc = svcOf([rebuilt('2025-01-31', 500, 1), point('2026-02-28', 1000, 0)]);
    const expected = { assumedPoints: 1, firstDate: '2025-01-31', lastDate: '2025-01-31' };
    // The evolution charts, and the euro net-worth heatmap of the performance page:
    // the only figure there that is not already withheld when the lots are missing.
    expect((await svc.build('u1')).seriesAssumption).toEqual(expected);
    expect((await svc.performance('u1')).seriesAssumption).toEqual(expected);
  });

  it('says nothing when every sampled month end was really held', async () => {
    const svc = svcOf([point('2026-01-31', 900, 0), point('2026-02-28', 1000, 0)]);
    expect((await svc.build('u1')).seriesAssumption).toBeNull();
    expect((await svc.performance('u1')).seriesAssumption).toBeNull();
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

/**
 * The second axis, on the other thing a stored point rests on: the quantities. A
 * reconstructed point values a line with no dated lot at the quantity held today,
 * so the oldest stretch of every curve can describe a portfolio not yet owned. A
 * reader of the history has to answer both questions, hence two columns and not one.
 */
type Assumption =
  /** Answers a `seriesAssumption` block naming the drawn points that were rebuilt. */
  | 'series-assumption'
  /** Shows no figure drawn from the history. */
  | 'no-figure'
  /** Moves the stored breakdown whole, so the record survives the trip. */
  | 'carried'
  /** Draws an assumed figure and does not say so, with the reason it is left. */
  | 'debt';

interface ReaderDecision {
  file: string;
  handling: Handling;
  assumption: Assumption;
  why: string;
}

const SNAPSHOT_READERS: ReaderDecision[] = [
  {
    file: 'accounts/dashboard.service.ts',
    handling: 'series-gap',
    assumption: 'series-assumption',
    why: 'the net-worth curve and its change pill are drawn from these points, over the visible window',
  },
  {
    file: 'analytics/analytics.service.ts',
    handling: 'series-gap',
    assumption: 'series-assumption',
    why: 'both the evolution charts and every chained return rest on the sampled month ends',
  },
  {
    file: 'accounts/snapshots.service.ts',
    handling: 'no-figure',
    assumption: 'no-figure',
    why: 'reads the dates already recorded to avoid overwriting them; shows no figure to anyone',
  },
  {
    file: 'achievements/achievements.service.ts',
    handling: 'no-figure',
    assumption: 'no-figure',
    why: 'aggregates a count and a maximum to unlock a badge, and a badge is never a total to report',
  },
  {
    file: 'data-io/data-io.service.ts',
    handling: 'carried',
    assumption: 'carried',
    why: 'export and restore copy the whole breakdown, so a restored point still says what it rested on',
  },
  {
    file: 'demo/demo-seed.service.ts',
    handling: 'no-figure',
    assumption: 'no-figure',
    why: 'writes the frozen sample history; demo users are excluded from live valuation anyway',
  },
  {
    file: 'insights/insights.service.ts',
    handling: 'debt',
    assumption: 'debt',
    why: 'the year-change card would need every breakdown loaded for one sentence; measured cost first, question 66',
  },
  {
    file: 'data-io/wipe.service.ts',
    handling: 'no-figure',
    assumption: 'no-figure',
    why: 'the financial erasure counts the points it is about to take so the reader is told how many went, and reads no value out of any of them: there is no figure here a missing price or an assumed quantity could understate',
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

  it('answers on the quantities too, not only on the prices', () => {
    // A reader can be honest about the prices a point rested on and silent about
    // the quantities: that is exactly what the two curve readers were until now.
    for (const r of SNAPSHOT_READERS) expect(r.assumption, r.file).toBeTruthy();
  });
});
