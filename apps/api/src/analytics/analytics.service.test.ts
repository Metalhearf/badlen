import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  accountCategoryOf,
  ACCOUNT_TYPES,
  DEFAULT_GROWTH_RATE_PCT,
  LOCALES,
  accountTypeLabel,
} from '@badlen/shared';
import { AnalyticsService } from './analytics.service';
import { emptyDatabase, type TestDatabase } from '../common/test-db';

/** A month-end point as stored; the gross is the net unless a debt is named. */
interface Point {
  date: Date;
  net: string;
  gross?: string;
  liabilities?: string;
  breakdown: { byCat: Record<string, string> };
}

/**
 * The reader `user-1`, their net-worth history, and the preferences blob the milestone
 * ladder reads its custom rung out of. breakdown is the JSON object with a byCat map of
 * category -> value string.
 */
async function makeService(snapshots: Point[], preferences: unknown = null) {
  const { db, seed } = await emptyDatabase();
  await seed('User', [reader('user-1', preferences)]);
  await seed('NetWorthSnapshot', pointsOf('user-1', snapshots));
  return new AnalyticsService(db);
}

function reader(id: string, preferences: unknown = null) {
  return {
    id,
    email: `${id}@example.test`,
    username: id,
    passwordHash: 'x',
    isDemo: id === 'demo',
    preferences,
  };
}

function pointsOf(userId: string, snapshots: Point[]) {
  return snapshots.map((s) => ({ userId, gross: s.net, liabilities: '0', ...s }));
}

/** A stored quote, in the currency the valuation reads. */
interface Quote {
  assetId: string;
  date: Date;
  price: string;
  currency: string;
}

/** One EUR quote per held line, so a fixture silent about prices is a quoted book. */
function pricedLike(held: HeldLine[]): Quote[] {
  return held
    .filter((h) => h.assetId)
    .map((h) => ({
      assetId: h.assetId,
      date: new Date('2025-03-31T00:00:00.000Z'),
      price: '100',
      currency: 'EUR',
    }));
}

// One snapshot row as stored: the decimal columns plus the breakdown JSON.
function mk(date: string, net: number, byCat: Record<string, number>, liabilities = 0) {
  return {
    date: new Date(`${date}T00:00:00.000Z`),
    gross: (net + liabilities).toFixed(2),
    net: String(net),
    liabilities: String(liabilities),
    breakdown: {
      byCat: Object.fromEntries(Object.entries(byCat).map(([k, v]) => [k, v.toFixed(2)])),
    },
  };
}

// Seven month-end snapshots crossing 10k then 50k, with a trough at 2025-05.
function fixtures() {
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
    const svc = await makeService(fixtures());
    const res = await svc.build('user-1');

    // The rate a caller gets when it names none, and the rate the projections page opens
    // on, are one constant: a `5` written on both sides would let the page draw its curve
    // at one rhythm while the server dated the rungs printed under it at another.
    expect(res.rate).toBe(DEFAULT_GROWTH_RATE_PCT);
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
    const svc = await makeService(fixtures());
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

  // Dividing the drift by the sum of the categories present gives gross assets for a real
  // user and net worth for the demonstration account (property carried net of its loan).
  // One denominator instead: gross assets.
  it('divides the drift by gross assets, with the loan line out of the sum', async () => {
    const svc = await makeService([
      mk(
        '2026-07-31',
        137176.13,
        { immobilier: 240000, courant: 20500, passif: -123323.87 },
        123323.87,
      ),
    ]);
    const res = await svc.build('user-1');

    const point = res.drift[0]!;
    expect(point.byCat.immobilier).toBeCloseTo(92.13, 2); // 240000 / 260500
    expect(point.byCat.courant).toBeCloseTo(7.87, 2); // 20500 / 260500
    // Not 174.96 %, which is what dividing by the 137 176 net worth would give.
    expect(Object.values(point.byCat).reduce((a, b) => a + (b ?? 0), 0)).toBeCloseTo(100, 2);
    // The debt has no band: it is not one of the asset categories.
    expect(res.categories.map((c) => c.key)).toEqual(['courant', 'immobilier']);
  });

  // A checking account at -1200 gives `courant -0.5 %` beside `immobilier 100.5 %` unless
  // it is held out of the shares, and a 100 % stacked chart can draw neither.
  it('never returns a negative share when a category is in the red', async () => {
    const svc = await makeService([
      mk(
        '2026-07-31',
        115476.13,
        { immobilier: 240000, courant: -1200, passif: -123323.87 },
        124523.87,
      ),
    ]);
    const res = await svc.build('user-1');

    const point = res.drift[0]!;
    expect(point.byCat.immobilier).toBe(100);
    for (const pct of Object.values(point.byCat)) {
      expect(pct).toBeGreaterThanOrEqual(0);
      expect(pct).toBeLessThanOrEqual(100);
    }
    // A category that only ever sits in the red is not part of the asset mix.
    expect(res.categories.map((c) => c.key)).toEqual(['immobilier']);
  });

  it('names the outstanding debt on the series, so the gap to the net line is not a mystery', async () => {
    const svc = await makeService([
      mk(
        '2026-07-31',
        137176.13,
        { immobilier: 240000, courant: 20500, passif: -123323.87 },
        123323.87,
      ),
    ]);
    const res = await svc.build('user-1');

    const point = res.series[0]!;
    expect(point.titres).toBe(240000);
    expect(point.liquidites).toBe(20500);
    expect(point.dettes).toBe(123323.87);
    expect(point.titres + point.liquidites - point.dettes).toBeCloseTo(point.total, 2);
  });

  it('computes drawdown from the running peak, deepest at the trough', async () => {
    const svc = await makeService(fixtures());
    const res = await svc.build('user-1');

    // Peak 55000 at 2025-04, trough 45000 at 2025-05 -> -18.18%.
    const trough = res.drawdown.series.find((p) => p.date === '2025-05-31')!;
    expect(trough.dd).toBeCloseTo(-18.18, 1);
    const measured = res.drawdown.series.flatMap((p) => (p.dd === null ? [] : [p.dd]));
    expect(res.drawdown.max).toBe(Math.min(...measured));
    expect(res.drawdown.max).toBeCloseTo(-18.18, 1);

    // Current is the last point: 58000 vs peak 60000 -> -3.33%.
    expect(res.drawdown.current).toBeCloseTo(-3.33, 1);
    expect(res.drawdown.current).toBe(res.drawdown.series[res.drawdown.series.length - 1]!.dd);
  });

  it('marks reached milestones and projects the rest into the future', async () => {
    const svc = await makeService(fixtures());
    const res = await svc.build('user-1');

    const at = (threshold: number) => res.milestones.find((m) => m.threshold === threshold)!;

    // Reached thresholds carry a real YYYY-MM and no projection.
    expect(at(13200).reached).toBe('2025-03');
    expect(at(13200).projected).toBeNull();
    expect(at(34100).reached).toBe('2025-04');
    expect(at(34100).projected).toBeNull();

    // Unreached threshold: no reached date, a projected month past the latest data.
    const future = at(148100);
    expect(future.reached).toBeNull();
    expect(future.projected).toMatch(/^\d{4}-\d{2}$/);
    expect(future.projected! > '2025-07').toBe(true);
  });

  it('reads its default rungs off the distribution, and stops at the million', async () => {
    const res = await (await makeService(fixtures())).build('user-1');

    // The share is what makes a rung mean something, so every rung read off the deciles
    // carries one, in the order the deciles come in.
    expect(res.milestones.map((m) => m.share)).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90, null]);
    // The median rung is the median of the distribution and not a rounded neighbour.
    expect(res.milestones.find((m) => m.share === 50)!.threshold).toBe(148100);
    // And nothing above the million, which is where three rungs would go on an answer
    // almost nobody needs.
    expect(Math.max(...res.milestones.map((m) => m.threshold))).toBe(1000000);
    expect(res.milestones.some((m) => m.custom)).toBe(false);
  });

  it('slides the reader s own rung into the ladder, in order', async () => {
    const res = await (await makeService(fixtures(), { customMilestone: '90000' })).build('user-1');

    const own = res.milestones.filter((m) => m.custom);
    expect(own).toHaveLength(1);
    expect(own[0]!.threshold).toBe(90000);
    // It stands for itself, so it claims no share of the distribution.
    expect(own[0]!.share).toBeNull();
    // In order, between the fourth decile and the median, and dated like any other rung.
    const order = res.milestones.map((m) => m.threshold);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.indexOf(90000)).toBe(order.indexOf(77900) + 1);
    expect(own[0]!.projected).toMatch(/^\d{4}-\d{2}$/);
  });

  it('takes over a default rung rather than drawing two dots on one figure', async () => {
    const res = await (
      await makeService(fixtures(), { customMilestone: '148100' })
    ).build('user-1');

    expect(res.milestones.filter((m) => m.threshold === 148100)).toHaveLength(1);
    const median = res.milestones.find((m) => m.threshold === 148100)!;
    expect(median.custom).toBe(true);
    // Agreeing with the median does not cost the rung its meaning.
    expect(median.share).toBe(50);
  });

  it('marks the reader s own rung reached when they are already past it', async () => {
    const res = await (await makeService(fixtures(), { customMilestone: '20000' })).build('user-1');

    const own = res.milestones.find((m) => m.custom)!;
    expect(own.threshold).toBe(20000);
    expect(own.reached).toBe('2025-03');
    expect(own.projected).toBeNull();
  });

  it('ignores a stored rung that is empty, zero or not a figure', async () => {
    for (const stored of ['', '0', 'plus tard', null, undefined]) {
      const res = await (
        await makeService(fixtures(), { customMilestone: stored })
      ).build('user-1');
      expect(res.milestones.some((m) => m.custom)).toBe(false);
      expect(res.milestones).toHaveLength(10);
    }
  });

  it('dates nothing, and divides by nothing, on a net worth at zero or in the red', async () => {
    const flat = [mk('2025-01-31', 0, {}), mk('2025-02-28', -4000, { courant: -4000 }, 4000)];
    const res = await (await makeService(flat, { customMilestone: '10000' })).build('user-1');

    expect(res.milestones).toHaveLength(11);
    for (const m of res.milestones) {
      expect(m.reached).toBeNull();
      expect(m.projected).toBeNull();
    }
  });

  it('does not project when the rate is zero', async () => {
    const svc = await makeService(fixtures());
    const res = await svc.build('user-1', 0);
    const future = res.milestones.find((m) => m.threshold === 148100)!;
    expect(future.reached).toBeNull();
    expect(future.projected).toBeNull();
  });
});

/**
 * A held line, on the account named after its type unless it names one, and on a security
 * of the same id; `asset` is what that security carries.
 */
interface HeldLine {
  accountId?: string;
  assetId: string;
  costBasis?: string | null;
  feesTotal?: string | null;
  account: { type: string };
  asset?: { ter: string; currency: string };
}

/** A dated lot on a line: one account and one security. */
interface Lot {
  accountId: string;
  assetId: string;
  date: Date;
  side: string;
  quantity: string;
  unitPrice: string;
  amount: string;
  fee: string;
}

interface Book {
  snapshots: Point[];
  trades: Lot[];
  held: HeldLine[];
  prices: Quote[];
}

/**
 * A reader and their book: the month-end points, the lots, the held lines with the accounts
 * and securities they sit on, and the stored quotes. A reader other than `user-1` gets
 * account and security ids of their own, and the demo reader is the demonstration account.
 */
async function seedBook(
  seed: TestDatabase['seed'],
  userId: string,
  book: Book,
  preferences: unknown = null,
) {
  const own = (id: string) => (userId === 'user-1' ? id : `${id}-${userId}`);
  const lines = book.held.map((h) => ({ ...h, accountId: h.accountId ?? `acc-${h.account.type}` }));
  await seed('User', [reader(userId, preferences)]);
  await seed(
    'Account',
    [...new Map(lines.map((l) => [l.accountId, l.account.type]))].map(([id, type]) => ({
      id: own(id),
      userId,
      name: id,
      type,
    })),
  );
  await seed(
    'Asset',
    [...new Map(lines.map((l) => [l.assetId, l.asset]))].map(([id, asset]) => ({
      id: own(id),
      userId,
      kind: 'etf',
      name: id,
      ter: asset?.ter,
      currency: asset?.currency,
    })),
  );
  await seed(
    'Holding',
    lines.map((l) => ({
      accountId: own(l.accountId),
      assetId: own(l.assetId),
      quantity: '1',
      costBasis: l.costBasis,
      feesTotal: l.feesTotal,
    })),
  );
  await seed(
    'PriceHistory',
    book.prices.map((q) => ({ ...q, assetId: own(q.assetId) })),
  );
  await seed('NetWorthSnapshot', pointsOf(userId, book.snapshots));
  await seed(
    'Trade',
    book.trades.map((t) => ({
      ...t,
      userId,
      accountId: own(t.accountId),
      assetId: own(t.assetId),
    })),
  );
}

/** The reader `user-1` and their book, for performance(). */
async function perfWorld(
  snapshots: Point[],
  trades: Lot[],
  held: HeldLine[] = [{ accountId: 'acc-pea', assetId: 'a1', account: { type: 'pea' } }],
  etfPrice?: unknown,
  // The preferences blob the reference index is read out of. Only reached when a price
  // source is wired, since a page with no comparison to draw does not ask for one.
  preferences: unknown = null,
  // The stored quotes, which decide which held lines the money-in is allowed to describe
  // (see `accounts/counted-cost.ts`). Left out, every held line gets one, so a fixture
  // silent about prices is a fully quoted book and the figures below are the ones this
  // file has always asserted. A fixture about the unquoted line passes its own rows.
  prices?: Quote[],
) {
  const world = await emptyDatabase();
  const book = { snapshots, trades, held, prices: prices ?? pricedLike(held) };
  await seedBook(world.seed, 'user-1', book, preferences);
  return { world, book, svc: new AnalyticsService(world.db, etfPrice as never) };
}

async function makePerfService(...args: Parameters<typeof perfWorld>) {
  return (await perfWorld(...args)).svc;
}

// Deposit 1000 in Jan and 1000 in Feb, invested value grows to 2100 then 2300.
function perfFixtures() {
  const snap = (date: string, net: number, invest: number) => ({
    date: new Date(`${date}T00:00:00.000Z`),
    net: String(net),
    breakdown: { byCat: { investissement: invest.toFixed(2) } },
  });
  const snapshots = [
    snap('2025-01-31', 1000, 1000),
    snap('2025-02-28', 2100, 2100),
    snap('2025-03-31', 2300, 2300),
  ];
  // A lot is on a line, which is one account and one security, so both travel: the fee book
  // of a line is looked up on the pair, and a lot naming only its security would be credited
  // to no line at all.
  const buy = (date: string, amount: number) => ({
    accountId: 'acc-pea',
    assetId: 'a1',
    date: new Date(`${date}T00:00:00.000Z`),
    side: 'buy',
    quantity: '1',
    unitPrice: String(amount),
    amount: String(amount),
    fee: '5',
  });
  const trades = [buy('2025-01-15', 1000), buy('2025-02-15', 1000)];
  return { snapshots, trades };
}

describe('AnalyticsService.performance', () => {
  it('sums net investment contributions from Trade lots', async () => {
    const { snapshots, trades } = perfFixtures();
    const svc = await makePerfService(snapshots, trades);
    const res = await svc.performance('user-1');

    expect(res.summary.contributionsNet).toBe(2000);
    expect(res.summary.investedValue).toBe(2300);
    expect(res.summary.unrealizedGain).toBe(300); // 2300 - 2000
    expect(res.lotCoverage).toEqual({
      investedLines: 1,
      linesWithLots: 1,
      linesWithoutLots: 0,
      linesWithoutPrice: 0,
    });
    expect(res.note).toMatch(/PEA/i);
  });

  it('computes Modified Dietz monthly returns and chains them (TTWR)', async () => {
    const { snapshots, trades } = perfFixtures();
    const svc = await makePerfService(snapshots, trades);
    const res = await svc.performance('user-1');

    const row = res.monthly.find((m) => m.year === 2025)!;
    // Feb: the 1000 is paid in on the 15th of a 28-day month, so it weighs (28-15)/28 =
    // 0.4643 of the month: (2100 - 1000 - 1000) / (1000 + 464.29) = 100/1464.29 = 6.83%.
    expect(row.values[1]).toBeCloseTo(6.83, 1);
    // Mar: (2300 - 2100 - 0) / (2100 + 0) = 200/2100 = 9.52%.
    expect(row.values[2]).toBeCloseTo(9.52, 1);
    // Jan is the first sampled month, no prior value -> null.
    expect(row.values[0]).toBeNull();
    // Annual TWR = (1.0683 * 1.0952) - 1 = 17.00%.
    expect(row.annual).toBeCloseTo(17.0, 1);
    // Annualized TTWR is positive and finite.
    expect(res.summary.ttwr).not.toBeNull();
    expect(Number.isFinite(res.summary.ttwr!)).toBe(true);
    expect(res.summary.ttwr!).toBeGreaterThan(0);
  });

  it('returns a finite IRR for a simple deposit-then-grow case', async () => {
    const { snapshots, trades } = perfFixtures();
    const svc = await makePerfService(snapshots, trades);
    const res = await svc.performance('user-1');

    expect(res.summary.tri).not.toBeNull();
    expect(Number.isFinite(res.summary.tri!)).toBe(true);
    expect(res.summary.tri!).toBeGreaterThan(0);
  });

  it('builds an annual table with organic gain and household apports', async () => {
    const { snapshots, trades } = perfFixtures();
    const svc = await makePerfService(snapshots, trades);
    const res = await svc.performance('user-1');

    const y = res.annual.find((a) => a.year === 2025)!;
    // start falls back to the first month of the year (no prior Dec close).
    expect(y.start).toBe(1000);
    expect(y.end).toBe(2300);
    // organic gain = (endTit - startTit) - February's 1000; January's is in the first point.
    expect(y.gainEur).toBe(300);
    // apports = net-worth change not explained by the equity gain.
    expect(y.apports).toBe(2300 - 1000 - 300);
  });

  /**
   * A reader who typed their holdings by hand has no dated lot: no route creates
   * one, and the only two writers of the table are the demonstration seeding and a
   * restore. Read as zero money in, the whole value of their portfolio
   * became an unrealized gain, the annual table booked every euro they deposited as
   * a market gain, and the volatility tile read a confident 0.0 %.
   *
   * Which is not the same as having nothing to say. Such a reader typed what each line
   * cost, and that amount is the sum of the line's buy lots less what its sales took back
   * out, missing only the dates. So the money-in and the gain are answered off it while
   * every rate over time stays blank, and the summary reports which source answered so the
   * page can put the difference in words instead of showing a figure and a dash as though
   * they were the same measurement.
   */
  describe('when the dated lots do not cover the invested lines', () => {
    it('reads the money-in off the typed amounts, and leaves the dated figures blank', async () => {
      // The decision: a stated cost basis is the same quantity as the sum of a line's buy
      // lots, to the date apart, so it answers what went in exactly while the returns,
      // which are rates over time, still have nothing to stand on. Both halves come back
      // from the same call and the summary says which source answered, because two figures
      // of unlike provenance side by side have to name themselves.
      const { snapshots } = perfFixtures();
      const svc = await makePerfService(
        snapshots,
        [],
        [
          { assetId: 'a1', costBasis: '1200', account: { type: 'pea' } },
          { assetId: 'a2', costBasis: '800', account: { type: 'cto' } },
        ],
      );
      const res = await svc.performance('user-1');

      expect(res.lotCoverage).toEqual({
        investedLines: 2,
        linesWithLots: 0,
        linesWithoutLots: 2,
        linesWithoutPrice: 0,
      });
      expect(res.summary.investedValue).toBe(2300);
      expect(res.summary.contributionsNet).toBe(2000);
      expect(res.summary.contributionsSource).toBe('costBasis');
      expect(res.summary.unrealizedGain).toBe(300);
      expect(res.summary.unrealizedGainPct).toBe(15);
      // Everything that needs to know when, and not only how much.
      expect(res.summary.volatility).toBeNull();
      expect(res.summary.ttwr).toBeNull();
      expect(res.summary.tri).toBeNull();
      expect(res.summary.sharpe).toBeNull();
      expect(res.monthly.every((m) => m.values.every((v) => v === null))).toBe(true);
      for (const row of res.annual) {
        expect(row.gainEur).toBeNull();
        expect(row.apports).toBeNull();
        expect(row.perfPct).toBeNull();
      }
    });

    it('states no money-in when one line never carried an amount either', async () => {
      // A line whose amount was never typed would simply drop out of the sum, and the
      // money-in would come back short by its whole cost: a gain nobody made. Nothing is
      // said instead.
      const { snapshots } = perfFixtures();
      const svc = await makePerfService(
        snapshots,
        [],
        [
          { assetId: 'a1', costBasis: '1200', account: { type: 'pea' } },
          { assetId: 'a2', costBasis: null, account: { type: 'cto' } },
        ],
      );
      const res = await svc.performance('user-1');

      expect(res.summary.investedValue).toBe(2300); // measured, and it stays
      expect(res.summary.contributionsNet).toBeNull();
      expect(res.summary.contributionsSource).toBeNull();
      expect(res.summary.unrealizedGain).toBeNull();
      expect(res.summary.unrealizedGainPct).toBeNull();
    });

    it('refuses the same figures when only some lines carry lots', async () => {
      // The half-covered case is the one that produced absurd numbers rather than a
      // quiet zero: the value of the uncovered line lands entirely in the gain and
      // divides a real rise by a money-in nobody recorded.
      //
      // And it is the case the typed amounts do NOT rescue, though both lines carry one
      // here. As soon as a dated lot exists the lots answer for that line, cost included,
      // so a sum over both sources would be one line's lots added to another line's form:
      // a figure that describes neither book. The fallback is for a total absence of lots
      // and nothing short of it.
      const { snapshots, trades } = perfFixtures();
      const svc = await makePerfService(snapshots, trades, [
        { assetId: 'a1', costBasis: '1200', account: { type: 'pea' } },
        { assetId: 'a2', costBasis: '800', account: { type: 'cto' } },
      ]);
      const res = await svc.performance('user-1');

      expect(res.lotCoverage).toEqual({
        investedLines: 2,
        linesWithLots: 1,
        linesWithoutLots: 1,
        linesWithoutPrice: 0,
      });
      expect(res.summary.contributionsNet).toBeNull();
      expect(res.summary.contributionsSource).toBeNull();
      expect(res.summary.contributionsNet).not.toBe(2000); // the two typed amounts
      expect(res.summary.contributionsNet).not.toBe(2800); // one line's lots plus the other's form
      expect(res.summary.unrealizedGain).toBeNull();
      expect(res.summary.ttwr).toBeNull();
      expect(res.monthly.every((m) => m.values.every((v) => v === null))).toBe(true);
    });

    it('keeps the volatility apart from a portfolio that never moved', async () => {
      // Two chained returns is the least that measures a dispersion. Below that, a tile
      // reading 0.0 % is claiming perfect stability.
      const { snapshots, trades } = perfFixtures();
      // Three month ends chain two returns: there is a dispersion, and it is stated.
      const measured = await (await makePerfService(snapshots, trades)).performance('user-1');
      expect(measured.summary.volatility).toBeGreaterThan(0);
      // Two month ends chain one: nothing to measure.
      const single = await (
        await makePerfService(snapshots.slice(0, 2), trades)
      ).performance('user-1');
      expect(single.summary.volatility).toBeNull();
    });
  });

  /**
   * Why the crypto side of a portfolio is out of these figures. Neither "they have no
   * Trade lots" nor "a non-equity move that lacks dated lots" is the reason, and for
   * crypto the second is not even a fact: the only portfolio in the product that carries
   * lots at all gives its two coins three dated buys each. The real reason is the bucket
   * the value sits in,
   * `crypto` rather than `investissement`, and the contributions are scoped to the same
   * bucket so that flows and value always describe the same accounts.
   */
  describe('what keeps the crypto side out of the return math', () => {
    // A pea line and a crypto line, both held, both carrying dated buys, with the coins
    // worth more than the securities so a leak cannot hide inside a rounding.
    function mixedFixtures(cryptoLots = true) {
      const snap = (date: string, invest: number, crypto: number) => ({
        date: new Date(`${date}T00:00:00.000Z`),
        net: String(invest + crypto),
        breakdown: { byCat: { investissement: invest.toFixed(2), crypto: crypto.toFixed(2) } },
      });
      const snapshots = [
        snap('2025-01-31', 1000, 2000),
        snap('2025-02-28', 2100, 3000),
        snap('2025-03-31', 2300, 5000),
      ];
      const buy = (date: string, amount: number, accountId: string, assetId: string) => ({
        accountId,
        assetId,
        date: new Date(`${date}T00:00:00.000Z`),
        side: 'buy',
        quantity: '1',
        unitPrice: String(amount),
        amount: String(amount),
        fee: '5',
      });
      const trades = [
        buy('2025-01-15', 1000, 'acc-pea', 'a1'),
        buy('2025-02-15', 1000, 'acc-pea', 'a1'),
        ...(cryptoLots
          ? [buy('2025-01-20', 4000, 'acc-coins', 'c1'), buy('2025-02-20', 1000, 'acc-coins', 'c1')]
          : []),
      ];
      const held = [
        { accountId: 'acc-pea', assetId: 'a1', feesTotal: null, account: { type: 'pea' } },
        {
          accountId: 'acc-coins',
          assetId: 'c1',
          feesTotal: '30',
          account: { type: 'crypto_wallet' },
        },
      ];
      return { snapshots, trades, held };
    }

    it('scopes value, flows and fees to the invested bucket, lots or no lots', async () => {
      const { snapshots, trades, held } = mixedFixtures();
      const res = await (await makePerfService(snapshots, trades, held)).performance('user-1');

      // The coins are worth more than the securities on the last month end, and none of
      // their 5 000 of dated buys is money in as far as this page is concerned.
      expect(res.summary.investedValue).toBe(2300);
      expect(res.summary.investedValue).not.toBe(7300); // the whole net worth
      expect(res.summary.contributionsNet).toBe(2000);
      expect(res.summary.contributionsNet).not.toBe(7000); // every dated buy on file
      expect(res.summary.unrealizedGain).toBe(300);
      // The crypto line is held and carries lots, and it is still not an invested line.
      expect(res.lotCoverage).toEqual({
        investedLines: 1,
        linesWithLots: 1,
        linesWithoutLots: 0,
        linesWithoutPrice: 0,
      });
      // Its fees are outside the cost of ownership for the same reason. What is inside is
      // the fees of the PEA line's own two lots, 5 each: that line carries lots, so its
      // fees come off them and the empty column it also carries is not read.
      expect(res.summary.feesTotal).toBe(10);
      expect(res.summary.feesTotal).not.toBe(20); // the coins' two lots counted as well
      expect(res.summary.feesTotal).not.toBe(30); // the amount typed on the crypto line
    });

    it('does not blank the page over a crypto line with no lot of its own', async () => {
      const { snapshots, trades, held } = mixedFixtures(false);
      const res = await (await makePerfService(snapshots, trades, held)).performance('user-1');

      // Were the coins judged on their lots rather than on their bucket, this lotless
      // line would count as an invested line without lots, which silences every figure.
      expect(res.lotCoverage).toEqual({
        investedLines: 1,
        linesWithLots: 1,
        linesWithoutLots: 0,
        linesWithoutPrice: 0,
      });
      expect(res.summary.contributionsNet).toBe(2000);
      expect(res.summary.unrealizedGain).toBe(300);
      expect(res.summary.ttwr).not.toBeNull();
    });
  });

  describe('the accounts the note names against the accounts the figures count', () => {
    // A PEA and a securities account, both held, both carrying dated buys. The two
    // are one and the same to this page, because `accountCategoryOf` files pea and cto
    // under the same 'investissement' bucket.
    function ctoFixtures() {
      const snap = (date: string, invest: number) => ({
        date: new Date(`${date}T00:00:00.000Z`),
        net: String(invest),
        breakdown: { byCat: { investissement: invest.toFixed(2) } },
      });
      const snapshots = [
        snap('2025-01-31', 1500),
        snap('2025-02-28', 2600),
        snap('2025-03-31', 3000),
      ];
      const buy = (
        date: string,
        amount: number,
        accountId: string,
        assetId: string,
        fee: number,
      ) => ({
        accountId,
        assetId,
        date: new Date(`${date}T00:00:00.000Z`),
        side: 'buy',
        quantity: '1',
        unitPrice: String(amount),
        amount: String(amount),
        fee: String(fee),
      });
      const trades = [
        buy('2025-01-15', 1000, 'acc-pea', 'a1', 5),
        buy('2025-01-20', 500, 'acc-cto', 'b1', 7),
        buy('2025-02-15', 1000, 'acc-pea', 'a1', 5),
      ];
      const held = [
        { accountId: 'acc-pea', assetId: 'a1', feesTotal: null, account: { type: 'pea' } },
        {
          accountId: 'acc-cto',
          assetId: 'b1',
          feesTotal: '40',
          account: { type: 'cto' },
        },
      ];
      return { snapshots, trades, held };
    }

    it('counts a securities account exactly like a PEA, in flows, coverage and fees', async () => {
      const { snapshots, trades, held } = ctoFixtures();
      const res = await (await makePerfService(snapshots, trades, held)).performance('user-1');

      // The 500 bought on the CTO is money in, and the line is one of the lines the
      // coverage waits for. A page that really covered the two French wrappers only
      // would answer the figures on the right of each pair.
      expect(res.summary.contributionsNet).toBe(2500);
      expect(res.summary.contributionsNet).not.toBe(2000);
      expect(res.lotCoverage).toEqual({
        investedLines: 2,
        linesWithLots: 2,
        linesWithoutLots: 0,
        linesWithoutPrice: 0,
      });
      expect(res.summary.investedValue).toBe(3000);
      expect(res.summary.unrealizedGain).toBe(500);
      // The brokerage fees are part of the cost of ownership for the same reason: the PEA
      // line's two lots at 5 and the CTO line's one at 7. Both lines carry lots, so both are
      // answered by them, and the 40 typed on the CTO line has stopped being read.
      expect(res.summary.feesTotal).toBe(17);
      expect(res.summary.feesTotal).not.toBe(10); // the CTO line left out
      expect(res.summary.feesTotal).not.toBe(40); // the amount typed, still in its column
    });

    it('names every account type of the invested bucket, and no other, in both languages', async () => {
      const { snapshots, trades, held } = ctoFixtures();
      const invested = ACCOUNT_TYPES.filter(
        (t) => accountCategoryOf({ type: t }) === 'investissement',
      );
      // Spelled out rather than derived, so a fourth type joining the bucket reddens
      // this line as well as the two loops below.
      expect([...invested].sort()).toEqual(['av', 'cto', 'pea']);

      for (const locale of LOCALES) {
        const res = await (
          await makePerfService(snapshots, trades, held)
        ).performance('user-1', undefined, locale);
        const note = res.note!.toLowerCase();
        // Every account the figures are made of is named, by the label the account
        // picker shows for it, so the reader can tell whether theirs is in.
        for (const type of invested) {
          expect(note, `${locale}/${type}`).toContain(accountTypeLabel(type, locale).toLowerCase());
        }
        // And no account the figures leave out is named as one of them.
        for (const type of ACCOUNT_TYPES.filter(
          (t) => accountCategoryOf({ type: t }) !== 'investissement',
        )) {
          expect(note, `${locale}/${type}`).not.toContain(
            accountTypeLabel(type, locale).toLowerCase(),
          );
        }
        // The one exclusion the note does state is the category, not an account type.
        expect(note).toContain('crypto');
      }
    });
  });

  /** The one invested line every benchmark case below is drawn from. */
  const onePeaLine = [{ accountId: 'acc-pea', assetId: 'a1', account: { type: 'pea' } }];

  /**
   * A price source answering one close per month, in euros, as Yahoo's history reads.
   * Keyed YYYY-MM because that is what the benchmark samples; the day is the month end.
   */
  function closesOf(byMonth: Record<string, number>) {
    return {
      getHistory: vi.fn().mockResolvedValue({
        currency: 'EUR',
        points: Object.entries(byMonth).map(([month, close]) => ({
          date: `${month}-28`,
          close,
        })),
      }),
    };
  }

  it('returns a null benchmark when no ETF price service is wired', async () => {
    const { snapshots, trades } = perfFixtures();
    const svc = await makePerfService(snapshots, trades);
    const res = await svc.performance('user-1');
    expect(res.benchmark).toBeNull();
  });

  it('builds a benchmark rebased to 100 with both return figures', async () => {
    const { snapshots, trades } = perfFixtures();
    const etfPrice = closesOf({ '2025-01': 100, '2025-02': 110, '2025-03': 121 });
    const svc = await makePerfService(snapshots, trades, onePeaLine, etfPrice);
    const res = await svc.performance('user-1');

    expect(res.benchmark).not.toBeNull();
    const b = res.benchmark!;
    // The reader never chose, so the world index answers, and the answer names both what
    // the reader asked for and what was really read.
    expect(b.key).toBe('world');
    expect(b.label).toBe('MSCI World');
    expect(b.proxyTicker).toBe('CW8.PA');
    expect(b.proxy).toContain('Amundi MSCI World');
    expect(etfPrice.getHistory).toHaveBeenCalledWith('CW8.PA', 'max');
    expect(b.baseMonth).toBe('2025-01');
    expect(b.series).toHaveLength(3);
    // Both curves start at 100 on the shared first month.
    expect(b.series[0]!.index).toBe(100);
    expect(b.series[0]!.portfolio).toBe(100);
    expect(b.series[2]!.index).toBeCloseTo(121, 2);
    // Portfolio TWR index: 100 * 1.0683 * 1.0952 = ~117.00.
    expect(b.series[2]!.portfolio).toBeCloseTo(117.0, 1);
    expect(b.indexReturnPct).toBeCloseTo(21, 1);
    expect(b.portfolioReturnPct).toBeCloseTo(17.0, 1);
  });

  /**
   * Which index the comparison is drawn against, and the one thing choosing must not do.
   *
   * The reader's choice lives with their other preferences, so it follows the account onto
   * another browser instead of being a state of this one. The query parameter exists for a
   * single reason, stated in the DTO: the page that has just written the preference asks
   * for the matching curve without waiting on a write it does not await.
   */
  describe('the reference index the reader chose', () => {
    const closes = { '2025-01': 100, '2025-02': 110, '2025-03': 121 };

    it('reads the stored preference and fetches that tracker', async () => {
      const { snapshots, trades } = perfFixtures();
      const etfPrice = closesOf(closes);
      const svc = await makePerfService(snapshots, trades, onePeaLine, etfPrice, {
        benchmark: 'sp500',
      });

      const res = await svc.performance('user-1');

      expect(etfPrice.getHistory).toHaveBeenCalledWith('500.PA', 'max');
      expect(res.benchmark!.key).toBe('sp500');
      expect(res.benchmark!.label).toBe('S&P 500');
    });

    it('lets the request name an index for that answer only', async () => {
      const { snapshots, trades } = perfFixtures();
      const etfPrice = closesOf(closes);
      const svc = await makePerfService(snapshots, trades, onePeaLine, etfPrice, {
        benchmark: 'sp500',
      });

      const res = await svc.performance('user-1', undefined, 'fr', 'eurostoxx50');

      expect(etfPrice.getHistory).toHaveBeenCalledWith('C50.PA', 'max');
      expect(res.benchmark!.key).toBe('eurostoxx50');
    });

    it('falls back to the world index on a key this build cannot read', async () => {
      // The column is JSON and another build may have written it. A key nobody here knows
      // has to cost the reader nothing: they get the default comparison, not an error and
      // not an empty card.
      const { snapshots, trades } = perfFixtures();
      const etfPrice = closesOf(closes);
      const svc = await makePerfService(snapshots, trades, onePeaLine, etfPrice, {
        benchmark: 'nikkei-eventually',
      });

      const res = await svc.performance('user-1');

      expect(etfPrice.getHistory).toHaveBeenCalledWith('CW8.PA', 'max');
      expect(res.benchmark!.key).toBe('world');
    });

    it('asks the user row nothing when there is no comparison to draw', async () => {
      // No price source: the card is absent whatever the reader chose, so the preference
      // is not worth a query.
      const { snapshots, trades } = perfFixtures();
      const { world, svc } = await perfWorld(snapshots, trades);

      const res = await svc.performance('user-1');

      expect(res.benchmark).toBeNull();
      expect(world.statements().filter((s) => s.includes('"User"'))).toEqual([]);
    });

    /**
     * The guarantee that makes the card readable: the reader's own performance is theirs,
     * not a function of what they are compared to.
     *
     * Both figures are pinned, not just the total: a curve that agreed at the end and
     * differed in the middle would be the same defect. The index figures are asserted to
     * differ in the same breath, so a version that answered one frozen series for the
     * three keys could not pass by holding everything still.
     */
    it('leaves every figure of the reader untouched from one index to the next', async () => {
      const { snapshots, trades } = perfFixtures();
      const perIndex = {
        world: { '2025-01': 100, '2025-02': 110, '2025-03': 121 },
        sp500: { '2025-01': 50, '2025-02': 47, '2025-03': 61 },
        eurostoxx50: { '2025-01': 4000, '2025-02': 4200, '2025-03': 4100 },
      };
      const answers: Awaited<ReturnType<AnalyticsService['performance']>>[] = [];
      for (const [key, closes] of Object.entries(perIndex)) {
        const svc = await makePerfService(snapshots, trades, onePeaLine, closesOf(closes), {
          benchmark: key,
        });
        answers.push(await svc.performance('user-1'));
      }
      const [world, sp500, euro] = answers;

      // The summary of the page: identical to the last decimal it prints.
      expect(sp500!.summary).toEqual(world!.summary);
      expect(euro!.summary).toEqual(world!.summary);
      // And the portfolio curve of the comparison itself, point by point.
      const own = (r: (typeof answers)[number]) => r.benchmark!.series.map((p) => p.portfolio);
      expect(own(sp500!)).toEqual(own(world!));
      expect(own(euro!)).toEqual(own(world!));
      expect(sp500!.benchmark!.portfolioReturnPct).toBe(world!.benchmark!.portfolioReturnPct);
      expect(euro!.benchmark!.portfolioReturnPct).toBe(world!.benchmark!.portfolioReturnPct);
      // What did move: three indices, three different returns.
      expect(world!.benchmark!.indexReturnPct).toBeCloseTo(21, 2);
      expect(sp500!.benchmark!.indexReturnPct).toBeCloseTo(22, 2);
      expect(euro!.benchmark!.indexReturnPct).toBeCloseTo(2.5, 2);
    });
  });

  /** Yahoo is asked once a day per index, not on every visit. */
  describe('the reference series is kept for the day', () => {
    afterEach(() => vi.useRealTimers());
    const at = (iso: string) => vi.useFakeTimers({ now: new Date(iso), toFake: ['Date'] });

    it('fetches once a day, and again the next day', async () => {
      const { snapshots, trades } = perfFixtures();
      const etfPrice = closesOf({ '2025-01': 100, '2025-02': 110, '2025-03': 121 });
      const svc = await makePerfService(snapshots, trades, onePeaLine, etfPrice);

      at('2026-10-27T08:00:00Z');
      const first = await svc.performance('user-1');
      at('2026-10-27T23:00:00Z');
      const second = await svc.performance('user-1');
      expect(etfPrice.getHistory).toHaveBeenCalledTimes(1);
      expect(second.benchmark).toEqual(first.benchmark);

      at('2026-10-28T00:01:00Z');
      await svc.performance('user-1');
      expect(etfPrice.getHistory).toHaveBeenCalledTimes(2);
    });

    it('keeps the last series while Yahoo fails, and waits before asking again', async () => {
      const { snapshots, trades } = perfFixtures();
      const etfPrice = closesOf({ '2025-01': 100, '2025-02': 110, '2025-03': 121 });
      const svc = await makePerfService(snapshots, trades, onePeaLine, etfPrice);
      at('2026-10-27T08:00:00Z');
      const fresh = await svc.performance('user-1');

      etfPrice.getHistory.mockRejectedValue(new Error('Yahoo Finance unreachable'));
      at('2026-10-28T08:00:00Z');
      expect((await svc.performance('user-1')).benchmark).toEqual(fresh.benchmark);
      at('2026-10-28T08:10:00Z');
      expect((await svc.performance('user-1')).benchmark).toEqual(fresh.benchmark);
      expect(etfPrice.getHistory).toHaveBeenCalledTimes(2);

      at('2026-10-28T08:16:00Z');
      await svc.performance('user-1');
      expect(etfPrice.getHistory).toHaveBeenCalledTimes(3);
    });

    it('draws no comparison when Yahoo fails on a cold cache', async () => {
      const { snapshots, trades } = perfFixtures();
      const etfPrice = { getHistory: vi.fn().mockRejectedValue(new Error('timeout')) };
      const svc = await makePerfService(snapshots, trades, onePeaLine, etfPrice);

      const res = await svc.performance('user-1');

      expect(res.benchmark).toBeNull();
      expect(res.summary.investedValue).toBe(2300);
    });

    it('never reaches out for the demo account, which draws what a reader fetched', async () => {
      const { snapshots, trades } = perfFixtures();
      const etfPrice = closesOf({ '2025-01': 100, '2025-02': 110, '2025-03': 121 });
      const { world, book, svc } = await perfWorld(snapshots, trades, onePeaLine, etfPrice);
      // The same book on the demonstration account, so the two comparisons can differ only
      // by the series each was drawn against.
      await seedBook(world.seed, 'demo', book);

      at('2026-10-27T08:00:00Z');
      expect((await svc.performance('demo')).benchmark).toBeNull();
      expect(etfPrice.getHistory).not.toHaveBeenCalled();

      const reader = await svc.performance('user-1');
      // Even a day later: the demo keeps yesterday's series rather than asking for today's.
      at('2026-10-28T08:00:00Z');
      expect((await svc.performance('demo')).benchmark).toEqual(reader.benchmark);
      expect(etfPrice.getHistory).toHaveBeenCalledTimes(1);
    });
  });

  /**
   * A comparison that cannot be made honestly is absent, the way a missing price already
   * makes every other figure of this page absent rather than approximate.
   */
  describe('when the reference series cannot be compared', () => {
    it('refuses a series quoted in another currency', async () => {
      // The whole reason the catalogue names euro-quoted trackers: the reader's portfolio
      // is in euros and nothing here converts money, so a dollar series would show an
      // exchange rate as a difference in performance.
      const { snapshots, trades } = perfFixtures();
      const etfPrice = {
        getHistory: vi.fn().mockResolvedValue({
          currency: 'USD',
          points: [
            { date: '2025-01-31', close: 100 },
            { date: '2025-02-28', close: 110 },
            { date: '2025-03-31', close: 121 },
          ],
        }),
      };
      const svc = await makePerfService(snapshots, trades, onePeaLine, etfPrice);

      const res = await svc.performance('user-1');

      expect(res.benchmark).toBeNull();
      // And the figures of the reader are answered all the same.
      expect(res.summary.investedValue).toBe(2300);
    });

    it('skips a broken close instead of dividing by it', async () => {
      // A zero in the base month would scale the whole curve to infinity, and a zero later
      // would draw a fund that went to nothing. Both are a broken quote: the last real
      // value is carried forward, which is what a month with no close already gets.
      const { snapshots, trades } = perfFixtures();
      const etfPrice = closesOf({ '2025-01': 100, '2025-02': 0, '2025-03': 121 });
      const svc = await makePerfService(snapshots, trades, onePeaLine, etfPrice);

      const res = await svc.performance('user-1');

      expect(res.benchmark!.series.map((p) => p.index)).toEqual([100, 100, 121]);
    });

    it('starts later, and says so, when the series does not reach the first purchase', async () => {
      // Measured against the source: the euro-quoted S&P 500 tracker starts a year after
      // the world one. On a book older than that the comparison is the months the two
      // really share, both curves rebased together on the first of them, and `baseMonth`
      // is what puts that month on screen instead of leaving it to be guessed.
      const { snapshots, trades } = perfFixtures();
      const etfPrice = closesOf({ '2025-02': 110, '2025-03': 121 });
      const svc = await makePerfService(snapshots, trades, onePeaLine, etfPrice);

      const b = (await svc.performance('user-1')).benchmark!;

      expect(b.baseMonth).toBe('2025-02');
      expect(b.series.map((p) => p.date)).toEqual(['2025-02-28', '2025-03-31']);
      expect(b.series[0]!.index).toBe(100);
      expect(b.series[0]!.portfolio).toBe(100);
    });
  });

  /**
   * What summary.feesTotal is made of. Not the real cost of ownership, "TER included": it
   * is the brokerage of the invested lines and nothing else, because the fund's ongoing
   * charges are a percentage on the Asset, which this query does not even select, and no
   * code anywhere turns one into euros already paid. The first case puts a TER on the line's
   * Asset, so a reducer that read it would show; the second reads the queries themselves,
   * since a figure cannot include a column it never asked for.
   *
   * Per line the brokerage comes from the line's dated lots as soon as it carries one, which
   * is what the first case is on: two lots at 5 against 12 typed on the same line.
   */
  describe('what the cost-of-ownership figure is made of', () => {
    // A 30 000 line charging 0.20 % a year, carrying two dated lots at 5 of brokerage each,
    // and 12 typed in the form before those lots existed.
    const heldWithTer: HeldLine[] = [
      {
        accountId: 'acc-pea',
        assetId: 'a1',
        feesTotal: '12',
        account: { type: 'pea' },
        asset: { ter: '0.2', currency: 'EUR' },
      },
    ];

    it('sums the brokerage only, leaving the fund charges out', async () => {
      const { snapshots, trades } = perfFixtures();
      const res = await (
        await makePerfService(snapshots, trades, heldWithTer)
      ).performance('user-1');

      expect(res.summary.feesTotal).toBe(10); // the two lots
      expect(res.summary.feesTotal).not.toBe(12); // the amount typed, kept but unread
      // 2 300 of invested value at 0.20 % is 4.60 a year of charges. A figure that really
      // had the TER in it would answer one of these, depending on how it counted years.
      expect(res.summary.feesTotal).not.toBe(14.6);
      expect(res.summary.feesTotal).not.toBe(4.6);
    });

    it('never asks the database for the TER it is said to include', async () => {
      const { snapshots, trades } = perfFixtures();
      const { world, svc } = await perfWorld(snapshots, trades, heldWithTer);
      await svc.performance('user-1');

      const holdingReads = world.statements().filter((s) => s.includes('FROM "public"."Holding"'));
      expect(holdingReads).toHaveLength(1);
      const read = holdingReads[0]!;
      const columns = [...read.matchAll(/"Holding"\."(\w+)" AS/g)].map((m) => m[1]);
      // What the fee book, the coverage, the undated money-in and the rule deciding which
      // lines the money-in describes need, and no route to the Asset.
      expect(
        [...columns, ...(read.includes(') AS "account" FROM') ? ['account'] : [])].sort(),
      ).toEqual(['account', 'accountId', 'assetId', 'costBasis', 'feesTotal', 'worthlessAt']);
      expect(read).not.toContain('"Asset"');
      expect(world.statements().join('\n')).not.toContain('"ter"');
    });
  });
});
