import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Decimal } from 'decimal.js';
import { SnapshotsService } from './snapshots.service';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { toDecimal } from '../prisma/columns';

/**
 * The three stored columns of a daily point (gross / liabilities / net) are what
 * the header's two curves are drawn from, so they are pinned on both writers:
 * the live snapshot, which copies the valuation, and the reconstruction, which
 * recomputes them from price history and past balances.
 */

/** A held line, filed under an account of `account.type` (`acc-<type>` unless named). */
interface Line {
  accountId?: string;
  assetId: string;
  quantity: string;
  createdAt: Date;
  entryDate?: Date;
  worthlessAt?: Date | null;
  account: { type: string };
}
interface Balance {
  accountId: string;
  date: Date;
  balance: string;
  account: { type: string };
}
interface Quote {
  assetId: string;
  date: Date;
  price: string;
}
interface Lot {
  assetId: string;
  date: Date;
  side: string;
  quantity: string;
}
/** A point already stored before the call, live unless `reconstructed`. */
interface Taken {
  date: Date;
  net?: string;
  reconstructed?: boolean;
}
interface Security {
  id: string;
  kind: string;
  name?: string;
  ticker: string | null;
  coingeckoId: string | null;
}

/** A stored point, its three figures to the cent. */
interface StoredPoint {
  id: string;
  userId: string;
  date: Date;
  gross: string;
  liabilities: string;
  net: string;
  breakdown: {
    reconstructed: boolean;
    byCat: Record<string, string>;
    quantities: { assumed: number; dated: number };
    pricing: { unpricedHoldings: number; asOf: string | null };
  };
}

async function storedPoints(db: TestDatabase): Promise<StoredPoint[]> {
  const rows = await db.db.orm.public.NetWorthSnapshot.where({ userId: 'u1' })
    .orderBy((s) => s.date.asc())
    .all();
  return rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    date: r.date,
    gross: toDecimal(r.gross).toFixed(2),
    liabilities: toDecimal(r.liabilities).toFixed(2),
    net: toDecimal(r.net).toFixed(2),
    breakdown: r.breakdown as StoredPoint['breakdown'],
  }));
}

/**
 * The reader `u1`, their book seeded from the options, and the service over it. The
 * valuation and the price sources stay doubles, and the price services stay unreached
 * unless `assets` names a held one carrying a ticker, which is what the backfill walks.
 */
async function makeService(opts: {
  valuation?: unknown;
  holdings?: Line[];
  balances?: Balance[];
  prices?: Quote[];
  trades?: Lot[];
  existing?: Taken[];
  assets?: Security[];
  history?: unknown;
}) {
  const db = await emptyDatabase();
  await db.seed('User', [
    { id: 'u1', email: 'u1@example.test', username: 'u1', passwordHash: 'x' },
  ]);
  const holdings = (opts.holdings ?? []).map(({ account, ...h }) => ({
    ...h,
    accountId: h.accountId ?? `acc-${account.type}`,
    type: account.type,
  }));
  const balances = (opts.balances ?? []).map(({ account, ...b }) => ({ ...b, type: account.type }));
  const accounts = new Map<string, string>();
  for (const l of [...holdings, ...balances]) {
    if (!accounts.has(l.accountId)) accounts.set(l.accountId, l.type);
  }
  await db.seed(
    'Account',
    [...accounts].map(([id, type]) => ({ id, userId: 'u1', name: id, type })),
  );
  const named = new Map((opts.assets ?? []).map((a) => [a.id, a]));
  const assetIds = new Set([
    ...named.keys(),
    ...holdings.map((h) => h.assetId),
    ...(opts.prices ?? []).map((p) => p.assetId),
    ...(opts.trades ?? []).map((t) => t.assetId),
  ]);
  await db.seed(
    'Asset',
    [...assetIds].map((id) => ({ kind: 'etf', name: id, ...named.get(id), id, userId: 'u1' })),
  );
  await db.seed(
    'Holding',
    holdings.map(({ type: _type, ...h }) => h),
  );
  await db.seed(
    'ManualBalance',
    balances.map(({ type: _type, ...b }) => b),
  );
  await db.seed(
    'PriceHistory',
    (opts.prices ?? []).map((p) => ({ ...p })),
  );
  await db.seed(
    'Trade',
    (opts.trades ?? []).map((t) => ({
      ...t,
      userId: 'u1',
      accountId: holdings.find((h) => h.assetId === t.assetId)!.accountId,
      unitPrice: '0',
      amount: '0',
    })),
  );
  const existing = (opts.existing ?? []).map((t, i) => ({
    id: `taken-${i}`,
    userId: 'u1',
    date: t.date,
    gross: t.net ?? '0',
    liabilities: '0',
    net: t.net ?? '0',
    breakdown: t.reconstructed ? { reconstructed: true } : null,
  }));
  await db.seed('NetWorthSnapshot', existing);
  const seeded = new Set(existing.map((t) => t.id));
  const valuation = { computeForUser: vi.fn().mockResolvedValue(opts.valuation) };
  const price = { getBinanceDailyEur: vi.fn(), getMarketChartEur: vi.fn() };
  const etfPrice = { getHistory: vi.fn().mockResolvedValue(opts.history) };
  const svc = new SnapshotsService(db.db, valuation as never, price as never, etfPrice as never);
  /** The points the call wrote, oldest first: every stored one that was not seeded. */
  const written = async () => (await storedPoints(db)).filter((p) => !seeded.has(p.id));
  return { svc, db, price, written };
}

/** A 300 000 home, a 180 000 mortgage and a 20 000 passbook: gross != net. */
const mortgageValuation = {
  netWorth: { gross: '320000.00', liabilities: '180000.00', net: '140000.00' },
  allocation: [{ assetClass: 'real_estate', valueEur: '300000.00', pct: 93.75 }],
  accounts: [
    { id: 'a1', type: 'real_estate', valueEur: '300000.00' },
    { id: 'a2', type: 'savings', valueEur: '20000.00' },
    { id: 'a3', type: 'loan', valueEur: '-180000.00' },
  ],
};

const day = (d: string) => new Date(`${d}T00:00:00.000Z`);

/**
 * When the lines of these fixtures were created. Well before every price below, so the
 * bound the reconstruction applies to a line without dated lots never fires here: these
 * cases are about the valuation itself, and the bound has its own tests further down.
 */
const CREATED = day('2026-01-01');

/** A walk from 1900 writes some 46 000 points to a real database: seconds, not milliseconds. */
const WALK_FROM_1900_MS = 60_000;

/** Older than the deepest price series, for the cases about how far a curve reaches. */
const DEEP = day('2019-01-01');

describe('SnapshotsService.runForUser', () => {
  it("writes the three columns of the day's valuation", async () => {
    const { svc, db, written } = await makeService({ valuation: mortgageValuation });
    await svc.runForUser('u1');
    expect(await written()).toMatchObject([
      { userId: 'u1', gross: '320000.00', liabilities: '180000.00', net: '140000.00' },
    ]);
    // Same three columns on the update branch: a day re-run must not leave a
    // stale column behind.
    await db.sql('UPDATE "NetWorthSnapshot" SET gross = 1, liabilities = 2, net = 3');
    await svc.runForUser('u1');
    expect(await written()).toMatchObject([
      { gross: '320000.00', liabilities: '180000.00', net: '140000.00' },
    ]);
  });

  it('groups the accounts by category, loan included, to the cent', async () => {
    const { svc, written } = await makeService({ valuation: mortgageValuation });
    await svc.runForUser('u1');
    const [{ breakdown }] = (await written()) as [StoredPoint];
    expect(breakdown.byCat).toEqual({
      immobilier: '300000.00',
      livret: '20000.00',
      passif: '-180000.00',
    });
  });

  it('records zeros for an empty portfolio', async () => {
    const { svc, written } = await makeService({
      valuation: {
        netWorth: { gross: '0.00', liabilities: '0.00', net: '0.00' },
        allocation: [],
        accounts: [],
      },
    });
    await svc.runForUser('u1');
    const [point] = (await written()) as [StoredPoint];
    expect(point).toMatchObject({ gross: '0.00', liabilities: '0.00', net: '0.00' });
    expect(point.breakdown.byCat).toEqual({});
  });

  it('writes one point per reader per day', async () => {
    const { svc, written } = await makeService({ valuation: mortgageValuation });
    await svc.runForUser('u1');
    await svc.runForUser('u1');
    const points = await written();
    expect(points).toHaveLength(1);
    expect(points[0]!.userId).toBe('u1');
    // UTC midnight, so a point is never written twice for one calendar day.
    expect(points[0]!.date.toISOString()).toMatch(/T00:00:00\.000Z$/);
  });
});

describe('SnapshotsService: rebuilt history', () => {
  // A house and its mortgage held since July 1st, plus 10 ETF units, priced on
  // two days. Two reconstructed points come out of it.
  const fixtures = () => ({
    valuation: mortgageValuation,
    holdings: [
      {
        assetId: 'a-etf',
        quantity: '10',
        createdAt: CREATED,
        account: { type: 'pea' },
      },
    ],
    balances: [
      {
        accountId: 'acc-house',
        date: day('2026-07-01'),
        balance: '300000',
        account: { type: 'real_estate' },
      },
      {
        accountId: 'acc-loan',
        date: day('2026-07-01'),
        balance: '180000',
        account: { type: 'loan' },
      },
    ],
    prices: [
      { assetId: 'a-etf', date: day('2026-07-19'), price: '150' },
      { assetId: 'a-etf', date: day('2026-07-20'), price: '160' },
    ],
  });

  it('splits gross from liabilities instead of writing gross = net', async () => {
    const { svc, written } = await makeService(fixtures());
    const res = await svc.backfillForUser('u1');
    expect(res.points).toBe(2);
    const [first] = await written();
    // 10 x 150 + 300 000 d actifs, 180 000 de dette.
    expect(first).toMatchObject({
      gross: '301500.00',
      liabilities: '180000.00',
      net: '121500.00',
    });
    // Gross and net are two columns, and not one figure written twice.
    expect(first.gross).not.toBe(first.net);
  });

  it('checks that net = gross - liabilities on every rebuilt point', async () => {
    const { svc, written } = await makeService(fixtures());
    await svc.backfillForUser('u1');
    for (const row of await written()) {
      expect(new Decimal(row.gross).minus(row.liabilities).toFixed(2)).toBe(row.net);
    }
  });

  /**
   * The counterpart, on a rebuilt point, of the live grouping by category
   * above: the stored `byCat` is what the stacked curve of /evolution is drawn from, and
   * the three totals it was pinned on cannot see it. The share of a category is what
   * moves when a part is filed under the wrong account, and the totals do not move at
   * all: the reconstruction sums the same parts either way.
   *
   * Which is the whole reason `historyValuer` hands its parts back keyed by account
   * rather than summed. Filing a part under the category of the last account found
   * holding the security is the wrong answer for a fund held on a PEA and on a CTO at
   * once, and this is the only assertion that would notice.
   *
   * `accountId` is spelt out on the holding here, unlike the shared fixture, because the
   * key looked up in that map is what is being asserted.
   */
  it('breaks a rebuilt point down by category, to the cent', async () => {
    const { svc, written } = await makeService({
      ...fixtures(),
      holdings: [
        {
          accountId: 'acc-pea',
          assetId: 'a-etf',
          quantity: '10',
          createdAt: CREATED,
          account: { type: 'pea' },
        },
      ],
    });
    await svc.backfillForUser('u1');
    const [first, second] = await written();
    // The house and its mortgage under their own categories, and the 10 ETF units under
    // the category of the PEA holding them, not under the one the balances brought.
    expect(first.breakdown.byCat).toEqual({
      immobilier: '300000.00',
      passif: '-180000.00',
      investissement: '1500.00',
    });
    // Next day, one price higher: only the investment share moves.
    expect(second.breakdown.byCat).toEqual({
      immobilier: '300000.00',
      passif: '-180000.00',
      investissement: '1600.00',
    });
  });

  it('values each date at the last price known on that date', async () => {
    const { svc, written } = await makeService(fixtures());
    await svc.backfillForUser('u1');
    const rows = await written();
    expect(rows.map((r: { net: string }) => r.net)).toEqual(['121500.00', '121600.00']);
  });

  it('respects the quantity really held on the date, when lots exist', async () => {
    const { svc, written } = await makeService({
      ...fixtures(),
      trades: [{ assetId: 'a-etf', date: day('2026-07-20'), side: 'buy', quantity: '10' }],
    });
    await svc.backfillForUser('u1');
    const rows = await written();
    // Bought on the 20th: nothing held on the 19th, 10 units on the 20th.
    expect(rows[0]).toMatchObject({ gross: '300000.00', net: '120000.00' });
    expect(rows[1]).toMatchObject({ gross: '301600.00', net: '121600.00' });
  });

  // The reconstruction reads each series once, moving forward as the dates advance,
  // instead of rescanning it from its first point for every date. Three situations
  // could tell the two apart, and none of them may: a series consulted twice for the
  // same date (the same asset held in two accounts), a date that falls before a
  // series begins, and a date already recorded, which is skipped without the series
  // being asked about it.
  it('values the same whichever way the series are walked', async () => {
    const { svc, written } = await makeService({
      valuation: mortgageValuation,
      holdings: [
        {
          assetId: 'a-etf',
          quantity: '10',
          createdAt: CREATED,
          account: { type: 'pea' },
        },
        // The very same asset, held a second time on another account.
        {
          assetId: 'a-etf',
          quantity: '3',
          createdAt: CREATED,
          account: { type: 'cto' },
        },
        // Priced only from the 21st: worth nothing on the earlier dates, not skipped.
        {
          assetId: 'a-late',
          quantity: '2',
          createdAt: CREATED,
          account: { type: 'cto' },
        },
      ],
      balances: [],
      prices: [
        { assetId: 'a-etf', date: day('2026-07-19'), price: '150' },
        { assetId: 'a-etf', date: day('2026-07-20'), price: '160' },
        { assetId: 'a-etf', date: day('2026-07-21'), price: '170' },
        { assetId: 'a-late', date: day('2026-07-21'), price: '50' },
      ],
      // The 20th is already recorded, so that date is skipped mid-walk.
      existing: [{ date: day('2026-07-20') }],
    });
    await svc.backfillForUser('u1');
    const rows = await written();
    // 19th: 13 x 150 = 1950. 21st: 13 x 170 + 2 x 50 = 2310.
    expect(rows.map((r: { date: Date; net: string }) => [r.date, r.net])).toEqual([
      [day('2026-07-19'), '1950.00'],
      [day('2026-07-21'), '2310.00'],
    ]);
  });

  it('adds up the lots as the dates advance, sales included', async () => {
    const { svc, written } = await makeService({
      valuation: mortgageValuation,
      holdings: [
        {
          assetId: 'a-etf',
          quantity: '10',
          createdAt: CREATED,
          account: { type: 'pea' },
        },
      ],
      balances: [],
      prices: [
        { assetId: 'a-etf', date: day('2026-07-19'), price: '100' },
        { assetId: 'a-etf', date: day('2026-07-20'), price: '100' },
        { assetId: 'a-etf', date: day('2026-07-21'), price: '100' },
      ],
      trades: [
        { assetId: 'a-etf', date: day('2026-07-19'), side: 'buy', quantity: '10' },
        { assetId: 'a-etf', date: day('2026-07-20'), side: 'buy', quantity: '5' },
        { assetId: 'a-etf', date: day('2026-07-21'), side: 'sell', quantity: '12' },
      ],
    });
    await svc.backfillForUser('u1');
    const rows = await written();
    // 10, then 15, then 3 units at 100 each.
    expect(rows.map((r: { net: string }) => r.net)).toEqual(['1000.00', '1500.00', '300.00']);
  });

  it('does not overwrite a point already recorded', async () => {
    const { svc, written } = await makeService({
      ...fixtures(),
      existing: [{ date: day('2026-07-19') }],
    });
    const res = await svc.backfillForUser('u1');
    expect(res.points).toBe(1);
    expect((await written())[0].date).toEqual(day('2026-07-20'));
  });

  it(
    'refills the missing days only between 1900 and today, whatever the stored points say',
    async () => {
      const { svc, written } = await makeService({
        ...fixtures(),
        existing: [{ date: day('1800-01-01') }, { date: day('2200-01-01') }],
      });
      await svc.backfillForUser('u1');
      const days = (await written()).map((r: { date: Date }) => r.date.getTime());
      expect(Math.min(...days)).toBeGreaterThanOrEqual(day('1900-01-01').getTime());
      expect(Math.max(...days)).toBeLessThan(Date.now());
    },
    WALK_FROM_1900_MS,
  );

  it(
    'writes a walk from 1900 in batches of at most 1 000 rows',
    async () => {
      const f = fixtures();
      const { svc, db, written } = await makeService({
        ...f,
        balances: [{ ...f.balances[0]!, date: day('1900-01-01') }],
        existing: [{ date: day('1900-01-01') }, { date: day('2026-07-01') }],
      });
      const res = await svc.backfillForUser('u1');
      // The rows of each insert the walk sent, one parenthesised tuple of values per row.
      const sizes = db
        .statements()
        .filter((text) => text.startsWith('INSERT INTO "public"."NetWorthSnapshot"'))
        .map((text) => text.slice(text.indexOf(' VALUES ')).match(/\((?:\$\d+|DEFAULT)/g)!.length);
      expect(sizes.length).toBeGreaterThan(40);
      expect(Math.max(...sizes)).toBe(1_000);
      expect(res.points).toBe(sizes.reduce((a, b) => a + b, 0));
      expect((await written()).length).toBe(res.points);
    },
    WALK_FROM_1900_MS,
  );

  it("writes how many lines of the point rest on today's quantity", async () => {
    // The reader of the history cannot tell afterwards: a rebuilt point looks exactly
    // like a live one. Only the writer knows which lines it had to assume, so it
    // records the count with the figure.
    const { svc, written } = await makeService(fixtures());
    await svc.backfillForUser('u1');
    for (const row of await written()) {
      // One held line, no dated lot: the whole securities part is an assumption.
      expect(row.breakdown.quantities).toEqual({ assumed: 1, dated: 0 });
    }
  });

  /**
   * What the report says about the marks it did not remove.
   *
   * `unavailable` is empty on exactly the run a reader re-runs: a source answering
   * promptly with a history that stops short leaves every point before it marked, and
   * no outage is recorded anywhere. Without this the answer to "why is my curve still
   * dashed" is a report of a successful run.
   */
  describe('the lines a rebuilt point could not price', () => {
    // The ETF of the fixtures, plus a coin whose stored quotes start a day late: the
    // point of the 19th is rebuilt without it, the point of the 20th with it.
    const withLateCoin = () => ({
      ...fixtures(),
      assets: [{ id: 'a-coin', kind: 'crypto', name: 'Gnosis', coingeckoId: null, ticker: null }],
      holdings: [
        ...fixtures().holdings,
        {
          assetId: 'a-coin',
          quantity: '2',
          createdAt: CREATED,
          account: { type: 'crypto' },
        },
      ],
      prices: [...fixtures().prices, { assetId: 'a-coin', date: day('2026-07-20'), price: '90' }],
    });

    it('names the security, counts the points and gives the stretch', async () => {
      const { svc } = await makeService(withLateCoin());
      const res = await svc.backfillForUser('u1');
      expect(res.unavailable).toEqual([]);
      expect(res.unpriced).toEqual([
        { asset: 'Gnosis', points: 1, from: '2026-07-19', to: '2026-07-19' },
      ]);
    });

    it('says nothing when every rebuilt point was complete', async () => {
      const { svc } = await makeService(fixtures());
      expect((await svc.backfillForUser('u1')).unpriced).toEqual([]);
    });

    it('leaves out a day whose point was never written', async () => {
      // The 19th is already recorded, so the walk skips it: a mark the reader cannot
      // see is not a mark this report may claim.
      const { svc } = await makeService({
        ...withLateCoin(),
        existing: [{ date: day('2026-07-19') }],
      });
      expect((await svc.backfillForUser('u1')).unpriced).toEqual([]);
    });
  });

  it('does not count a quantity coming from the lots as assumed', async () => {
    const { svc, written } = await makeService({
      ...fixtures(),
      trades: [{ assetId: 'a-etf', date: day('2026-07-20'), side: 'buy', quantity: '10' }],
    });
    await svc.backfillForUser('u1');
    const rows = await written();
    // The 19th holds nothing yet: the line is not valued, so it is neither counted.
    expect(rows[0].breakdown.quantities).toEqual({ assumed: 0, dated: 0 });
    expect(rows[1].breakdown.quantities).toEqual({ assumed: 0, dated: 1 });
  });

  /**
   * Where a line without dated lots is allowed to begin.
   *
   * The reconstruction has no idea when such a line was bought. Unbounded, it values
   * today's quantity at every price it can find, back to the fund's inception: one
   * line entered two months ago produces a curve reaching back seven years and a
   * change pill measured from a day the reader owned nothing. The bound is the day
   * the reader says the line entered the portfolio, and the day the line was created
   * when they say nothing.
   */
  describe('where the rebuilt history begins', () => {
    const priced = (dates: string[]) =>
      dates.map((d) => ({ assetId: 'a-etf', date: day(d), price: '100' }));

    it('draws nothing before the line was created', async () => {
      const { svc, written } = await makeService({
        valuation: mortgageValuation,
        holdings: [
          {
            assetId: 'a-etf',
            quantity: '10',
            createdAt: day('2026-07-20'),
            account: { type: 'pea' },
          },
        ],
        balances: [],
        prices: priced(['2026-07-18', '2026-07-19', '2026-07-20', '2026-07-21']),
      });
      const res = await svc.backfillForUser('u1');
      // Four days of price history, two of them after the line existed.
      expect(res.points).toBe(2);
      expect((await written()).map((r: { date: Date }) => r.date)).toEqual([
        day('2026-07-20'),
        day('2026-07-21'),
      ]);
    });

    it('gives its past back to the reader who states an entry date', async () => {
      // The migrant: a portfolio held since before this install, typed in today. The
      // bound alone would cost them every year of it, which is why the field exists.
      const { svc, written } = await makeService({
        valuation: mortgageValuation,
        holdings: [
          {
            assetId: 'a-etf',
            quantity: '10',
            entryDate: day('2026-07-19'),
            createdAt: day('2026-07-21'),
            account: { type: 'pea' },
          },
        ],
        balances: [],
        prices: priced(['2026-07-18', '2026-07-19', '2026-07-20', '2026-07-21']),
      });
      const res = await svc.backfillForUser('u1');
      expect(res.points).toBe(3);
      expect((await written())[0].date).toEqual(day('2026-07-19'));
    });

    it('does not count a line not yet entered as assumed', async () => {
      // It did not weigh zero that day: it was not there. A line counted before it
      // existed would put a caveat on a point it had nothing to do with.
      const { svc, written } = await makeService({
        valuation: mortgageValuation,
        holdings: [
          {
            assetId: 'a-etf',
            quantity: '10',
            createdAt: day('2026-07-20'),
            account: { type: 'pea' },
          },
        ],
        balances: [
          {
            accountId: 'acc-house',
            date: day('2026-07-01'),
            balance: '300000',
            account: { type: 'real_estate' },
          },
        ],
        prices: priced(['2026-07-19', '2026-07-20']),
      });
      await svc.backfillForUser('u1');
      const rows = await written();
      expect(rows[0].breakdown.quantities).toEqual({ assumed: 0, dated: 0 });
      expect(rows[0].net).toBe('300000.00');
      expect(rows[1].breakdown.quantities).toEqual({ assumed: 1, dated: 0 });
      expect(rows[1].net).toBe('301000.00');
    });

    it('lets a line with dated lots start at its first lot, not at its creation', async () => {
      // A line restored from a backup carries lots that prove when it was held and a
      // `createdAt` that is the day of the restore. Bounding it there would throw away
      // the very history the lots prove, so the bound leaves lot-bearing lines alone.
      const { svc, written } = await makeService({
        valuation: mortgageValuation,
        holdings: [
          {
            assetId: 'a-etf',
            quantity: '10',
            createdAt: day('2026-07-21'),
            account: { type: 'pea' },
          },
        ],
        balances: [],
        prices: priced(['2026-07-19', '2026-07-20', '2026-07-21']),
        trades: [{ assetId: 'a-etf', date: day('2026-07-19'), side: 'buy', quantity: '10' }],
      });
      const res = await svc.backfillForUser('u1');
      expect(res.points).toBe(3);
      expect((await written())[0].date).toEqual(day('2026-07-19'));
    });
  });

  it('does not count a dated balance as assumed', async () => {
    // A history made of dated manual balances is exact: the reader stated a figure
    // for a date, and the reconstruction uses that date. Nothing to warn about.
    const { svc, written } = await makeService({ ...fixtures(), holdings: [] });
    await svc.backfillForUser('u1');
    for (const row of await written()) {
      expect(row.breakdown.quantities).toEqual({ assumed: 0, dated: 0 });
    }
  });

  it('clears its own points first, before recomputing them', async () => {
    const { svc, db, written } = await makeService({
      ...fixtures(),
      existing: [
        { date: day('2026-07-19'), net: '1.00', reconstructed: true },
        { date: day('2026-07-20'), net: '2.00' },
      ],
    });
    await db.seed('User', [
      { id: 'u2', email: 'u2@example.test', username: 'u2', passwordHash: 'x' },
    ]);
    await db.seed('NetWorthSnapshot', [
      {
        userId: 'u2',
        date: day('2026-07-19'),
        gross: '5',
        liabilities: '0',
        net: '5',
        breakdown: { reconstructed: true },
      },
    ]);
    await svc.backfillForUser('u1');
    // The rebuilt point of the 19th is recomputed; the live one of the 20th is not the
    // reconstruction's to drop, and another reader's points are not this reader's.
    expect(await written()).toMatchObject([
      { date: day('2026-07-19'), net: '121500.00', breakdown: { reconstructed: true } },
    ]);
    expect((await storedPoints(db)).map((p) => [p.date, p.net])).toEqual([
      [day('2026-07-19'), '121500.00'],
      [day('2026-07-20'), '2.00'],
    ]);
    expect(await db.sql('SELECT net FROM "NetWorthSnapshot" WHERE "userId" = $1', ['u2'])).toEqual([
      { net: '5.00' },
    ]);
  });

  it('rebuilds nothing without a price history', async () => {
    const { svc, written } = await makeService({ ...fixtures(), prices: [] });
    const res = await svc.backfillForUser('u1');
    expect(res.points).toBe(0);
    expect(await written()).toEqual([]);
  });

  // Someone underwater has a history like anyone else. A guard reading `net.lte(0)`
  // throws those dates away and starts their curve the day they surfaced, while the
  // live daily point records their net as it is.
  it('writes the points of a negative net worth', async () => {
    const { svc, written } = await makeService({
      ...fixtures(),
      // The mortgage without the house it paid for: 1 500 of ETF against
      // 180 000 owed.
      balances: [
        {
          accountId: 'acc-loan',
          date: day('2026-07-01'),
          balance: '180000',
          account: { type: 'loan' },
        },
      ],
    });
    const res = await svc.backfillForUser('u1');
    expect(res.points).toBe(2);
    // 10 x 150 of assets against 180 000 owed: the three columns stay honest.
    expect((await written())[0]).toMatchObject({
      gross: '1500.00',
      liabilities: '180000.00',
      net: '-178500.00',
    });
  });

  // What the guard is actually there for: a date the price history reaches but
  // where nothing is held and no balance is known carries no information.
  it('skips a date with nothing to record', async () => {
    const { svc, written } = await makeService({
      ...fixtures(),
      holdings: [
        {
          assetId: 'a-etf',
          quantity: '0',
          createdAt: CREATED,
          account: { type: 'pea' },
        },
      ],
      balances: [],
    });
    const res = await svc.backfillForUser('u1');
    expect(res.points).toBe(0);
    expect(await written()).toEqual([]);
  });

  // A net of exactly zero off real assets and real debts is a real point, not an
  // empty one, and the columns say so.
  it('writes a point whose net lands exactly on zero', async () => {
    const { svc, written } = await makeService({
      ...fixtures(),
      holdings: [],
      balances: [
        {
          accountId: 'acc-house',
          date: day('2026-07-01'),
          balance: '180000',
          account: { type: 'real_estate' },
        },
        {
          accountId: 'acc-loan',
          date: day('2026-07-01'),
          balance: '180000',
          account: { type: 'loan' },
        },
      ],
    });
    await svc.backfillForUser('u1');
    expect((await written())[0]).toMatchObject({
      gross: '180000.00',
      liabilities: '180000.00',
      net: '0.00',
    });
  });

  it('counts a loan balance as a debt, whatever its sign', async () => {
    const f = fixtures();
    const { svc, written } = await makeService({
      ...f,
      balances: f.balances.map((b) =>
        b.account.type === 'loan' ? { ...b, balance: '-180000' } : b,
      ),
    });
    await svc.backfillForUser('u1');
    expect((await written())[0]).toMatchObject({
      gross: '301500.00',
      liabilities: '180000.00',
      net: '121500.00',
    });
  });
});

/**
 * The currency a backfilled close is stored under. Hard-coded to EUR whatever Yahoo
 * says, it writes a US listing's dollars and an LSE listing's pence as euros, and
 * ValuationService, which selects EUR rows, takes them at face value. The daily-quote
 * path in AccountsService stores the real currency, so the two writers would disagree
 * about the same asset and the nightly backfill would win.
 */
describe('SnapshotsService: the currency of the rebuilt quotes', () => {
  const etfAsset = [{ id: 'a-etf', kind: 'etf', ticker: 'CW8.PA', coingeckoId: null }];
  const twoCloses = [
    { date: '2026-07-19', close: 150 },
    { date: '2026-07-20', close: 160 },
  ];
  // The backfill asks the sources about the securities the reader holds.
  const held = [{ assetId: 'a-etf', quantity: '1', createdAt: CREATED, account: { type: 'pea' } }];
  const storedCurrencies = async (db: TestDatabase) => [
    ...new Set(
      (await db.db.orm.public.PriceHistory.select('currency').all()).map((r) => r.currency),
    ),
  ];

  it('writes a euro quote under EUR', async () => {
    const { svc, db } = await makeService({
      valuation: mortgageValuation,
      holdings: held,
      assets: etfAsset,
      history: { currency: 'EUR', points: twoCloses },
    });
    await svc.backfillForUser('u1');
    expect(await storedCurrencies(db)).toEqual(['EUR']);
  });

  it('writes a dollar quote under USD, and not under EUR', async () => {
    const { svc, db } = await makeService({
      valuation: mortgageValuation,
      holdings: held,
      assets: [{ id: 'a-etf', kind: 'stock', ticker: 'FRUI', coingeckoId: null }],
      history: { currency: 'USD', points: twoCloses },
    });
    await svc.backfillForUser('u1');
    expect(await storedCurrencies(db)).toEqual(['USD']);
  });

  // A London listing quoted in pence is the loudest case: taken for euros, the
  // number is out by a factor of about a hundred.
  it('writes a pence quote under GBp', async () => {
    const { svc, db } = await makeService({
      valuation: mortgageValuation,
      holdings: held,
      assets: [{ id: 'a-etf', kind: 'etf', ticker: 'BSSL.L', coingeckoId: null }],
      history: { currency: 'GBp', points: twoCloses },
    });
    await svc.backfillForUser('u1');
    expect(await storedCurrencies(db)).toEqual(['GBp']);
  });
});

/**
 * Binance is the fourth network dependency, and the deepest one: its EUR pairs go
 * back years where CoinGecko's free tier stops at 365 days. Two things have to hold
 * for that depth to be worth the dependency. The backfill must keep what Binance
 * gives instead of levelling every coin down to the shortest source. And a Binance
 * that did not answer must be named, because a source that is down produces a curve
 * that starts later, which is exactly what nobody can tell from a true one.
 */
describe('how deep Binance reaches, and the outage that shortens it', () => {
  const btc = [{ id: 'a-btc', kind: 'crypto', ticker: 'BTC', coingeckoId: 'bitcoin' }];
  // The backfill asks the sources about the coins the reader holds.
  const held = [
    { assetId: 'a-btc', quantity: '1', createdAt: CREATED, account: { type: 'crypto_wallet' } },
  ];
  const storedDates = async (db: TestDatabase) =>
    (
      await db.db.orm.public.PriceHistory.where({ assetId: 'a-btc' })
        .orderBy((p) => p.date.asc())
        .select('date')
        .all()
    ).map((r) => r.date.toISOString().slice(0, 10));

  it('keeps the whole depth Binance served, without going back to CoinGecko', async () => {
    const { svc, db, price } = await makeService({
      valuation: mortgageValuation,
      holdings: held,
      assets: btc,
    });
    price.getBinanceDailyEur.mockResolvedValue({
      points: [
        { date: '2019-01-01', price: 3000 },
        { date: '2026-07-20', price: 60000 },
      ],
      outage: null,
    });

    const res = await svc.backfillForUser('u1');

    expect(price.getBinanceDailyEur).toHaveBeenCalledWith('BTCEUR');
    // The 365-day source is not consulted at all: aligning on it is the mistake.
    expect(price.getMarketChartEur).not.toHaveBeenCalled();
    expect(await storedDates(db)).toEqual(['2019-01-01', '2026-07-20']);
    expect(res.unavailable).toEqual([]);
  });

  it('names Binance when it is down, while falling back on the 365 days', async () => {
    const { svc, price } = await makeService({
      valuation: mortgageValuation,
      holdings: held,
      assets: btc,
    });
    price.getBinanceDailyEur.mockResolvedValue({
      points: [],
      outage: { source: 'Binance', reason: 'timeout' },
    });
    price.getMarketChartEur.mockResolvedValue([{ date: '2026-07-20', price: 60000 }]);

    const res = await svc.backfillForUser('u1');

    expect(price.getMarketChartEur).toHaveBeenCalledWith('bitcoin', 365, 0);
    expect(res.unavailable).toEqual([{ source: 'Binance', reason: 'timeout' }]);
  });

  // A pair Binance simply has no history for is an answer, not an outage, and the
  // report must not claim a source was down when it was not.
  it('declares no outage when Binance answers and has nothing for the pair', async () => {
    const { svc, price } = await makeService({
      valuation: mortgageValuation,
      holdings: held,
      assets: btc,
    });
    price.getBinanceDailyEur.mockResolvedValue({ points: [], outage: null });
    price.getMarketChartEur.mockResolvedValue([{ date: '2026-07-20', price: 60000 }]);

    const res = await svc.backfillForUser('u1');

    expect(price.getMarketChartEur).toHaveBeenCalledWith('bitcoin', 365, 0);
    expect(res.unavailable).toEqual([]);
  });
});

/**
 * The depth is only worth fetching if the reconstruction keeps it. Two coins, one
 * with six years of history and one with a year, and the question is which of the two
 * decides where the curve starts. The union, not the intersection: aligning on the
 * shortest source would throw away everything the deep one was fetched for.
 */
describe('the rebuild starts at the oldest quote, not at the latest start', () => {
  it('covers the union of the series and not their intersection', async () => {
    const { svc, written } = await makeService({
      valuation: mortgageValuation,
      holdings: [
        // Held since before the deepest series: the bound on a line without dated lots
        // is not what this case is about, and it must not be what decides its answer.
        {
          assetId: 'a-btc',
          quantity: '1',
          createdAt: DEEP,
          account: { type: 'crypto' },
        },
        {
          assetId: 'a-doge',
          quantity: '100',
          createdAt: DEEP,
          account: { type: 'crypto' },
        },
      ],
      balances: [],
      prices: [
        // Six years deep, the way a Binance pair comes back.
        { assetId: 'a-btc', date: day('2020-01-03'), price: '6000' },
        { assetId: 'a-btc', date: day('2026-07-20'), price: '60000' },
        // One year deep, the way CoinGecko's free tier comes back.
        { assetId: 'a-doge', date: day('2026-07-20'), price: '0.2' },
      ],
    });
    await svc.backfillForUser('u1');
    const rows = await written();
    expect(rows.map((r: { date: Date }) => r.date)).toEqual([day('2020-01-03'), day('2026-07-20')]);
    // The 2020 point holds the deep coin alone; the shallow one joins when it starts.
    expect(rows.map((r: { net: string }) => r.net)).toEqual(['6000.00', '60020.00']);
  });
});

/**
 * Correcting a past figure, and what happens to the days that were computed from it.
 *
 * A repair route that takes the point of the day and leaves the history as it was taken
 * leaves a balance corrected on 15 January with the point of 20 January still computed
 * from the wrong figure, and `backfillForUser` does not touch it either, because it only
 * fills dates that are absent. A reader who corrects an error means the error is
 * corrected, so every stored point from that day on is recomputed.
 */
describe('SnapshotsService.rewriteFrom', () => {
  const day = (d: string) => new Date(`${d}T00:00:00.000Z`);

  const savings = (date: string, balance: string) => ({
    accountId: 'acc-livret',
    date: day(date),
    balance,
    account: { type: 'savings' },
  });

  /** A stored point as it was taken, with the figure it was taken from. */
  const taken = (date: string, net: string, reconstructed = false) => ({
    date: day(date),
    net,
    reconstructed,
  });

  it('recomputes the points taken after the corrected date, and leaves the others', async () => {
    const { svc, db, written } = await makeService({
      valuation: mortgageValuation,
      holdings: [],
      balances: [savings('2026-01-10', '1000'), savings('2026-01-15', '2000')],
      prices: [],
      existing: [
        taken('2026-01-12', '1000.00'),
        taken('2026-01-20', '1000.00'),
        taken('2026-01-25', '1000.00'),
      ],
    });
    const res = await svc.rewriteFrom('u1', day('2026-01-15'));
    expect(res.rewritten).toBe(2);
    // The two days after the correction now carry the corrected balance; the day
    // before it is not touched at all, because nothing about it changed.
    expect((await written()).map((r: { date: Date; net: string }) => [r.date, r.net])).toEqual([
      [day('2026-01-20'), '2000.00'],
      [day('2026-01-25'), '2000.00'],
    ]);
    const stored = await storedPoints(db);
    expect(stored.map((p) => [p.date, p.net])).toEqual([
      [day('2026-01-12'), '1000.00'],
      [day('2026-01-20'), '2000.00'],
      [day('2026-01-25'), '2000.00'],
    ]);
    expect(stored[0]!.id).toBe('taken-0');
  });

  it('reaches a history made of dated balances, without a single quote', async () => {
    // The reader with two current accounts and no security at all. Their whole history
    // is live points and the price table is empty, so a rewrite that only walked the
    // dates it has prices for would silently do nothing for them.
    const { svc, written } = await makeService({
      valuation: mortgageValuation,
      holdings: [],
      balances: [savings('2026-01-10', '1000')],
      prices: [],
      existing: [taken('2026-02-01', '999.00')],
    });
    const res = await svc.rewriteFrom('u1', day('2026-01-10'));
    expect(res.rewritten).toBe(1);
    expect((await written())[0].net).toBe('1000.00');
  });

  it('deletes a point nothing is left of rather than leaving it wrong', async () => {
    // The balance the point rested on has been deleted: recomputing it gives nothing,
    // and writing nothing back is what leaves no stale figure behind.
    const { svc, db, written } = await makeService({
      valuation: mortgageValuation,
      holdings: [],
      balances: [],
      prices: [],
      existing: [taken('2026-02-01', '999.00')],
    });
    const res = await svc.rewriteFrom('u1', day('2026-01-01'));
    expect(res.rewritten).toBe(1);
    expect(await written()).toEqual([]);
    expect(await storedPoints(db)).toEqual([]);
  });

  it('walks only from the corrected day, on the quote each line stood on then', async () => {
    // A write dated today must not rebuild years of points nothing about it changed.
    const { svc, db, written } = await makeService({
      valuation: mortgageValuation,
      holdings: [
        {
          accountId: 'acc-pea',
          assetId: 'a-etf',
          quantity: '10',
          createdAt: day('2026-01-01'),
          account: { type: 'pea' },
        },
      ],
      balances: [],
      prices: [
        { assetId: 'a-etf', date: day('2026-01-05'), price: '100' },
        { assetId: 'a-etf', date: day('2026-01-20'), price: '110' },
      ],
      existing: [taken('2026-01-05', '1000.00', true), taken('2026-01-16', '0.00')],
    });
    await svc.rewriteFrom('u1', day('2026-01-15'));
    expect(
      (await written()).map((r: { date: Date; net: string; breakdown: { pricing: unknown } }) => [
        r.date,
        r.net,
        r.breakdown.pricing,
      ]),
    ).toEqual([
      [day('2026-01-16'), '1000.00', { unpricedHoldings: 0, asOf: '2026-01-05' }],
      [day('2026-01-20'), '1100.00', { unpricedHoldings: 0, asOf: '2026-01-20' }],
    ]);
    // The rebuilt point before the corrected day is left as it was taken.
    expect((await storedPoints(db))[0]).toMatchObject({ id: 'taken-0', net: '1000.00' });
    // And the price history is read from that day on, not from its first quote.
    const historyReads = db
      .statements()
      .filter((t) => t.startsWith('SELECT "PriceHistory"."assetId"'));
    expect(historyReads).toHaveLength(1);
    expect(historyReads[0]).toContain('"PriceHistory"."date" >= $');
  });

  it('touches nothing when the correction precedes no point', async () => {
    const { svc } = await makeService({
      valuation: mortgageValuation,
      holdings: [],
      balances: [savings('2026-01-10', '1000')],
      prices: [],
      existing: [taken('2026-01-05', '900.00')],
    });
    expect((await svc.rewriteFrom('u1', day('2026-02-01'))).rewritten).toBe(0);
  });

  /**
   * What a rewritten point says about its own freshness, which is the one thing the
   * decision could have lost. The old point recorded that a source was down that day;
   * the recomputation does not use a source at all, it uses the stored price history.
   * So the mark is not copied over, it is earned again: a line the history can now
   * price loses it, a line the history still cannot reach keeps it.
   */
  describe('the freshness mark of a rewritten point', () => {
    const held = (createdAt: string) => [
      {
        assetId: 'a-etf',
        quantity: '10',
        createdAt: day(createdAt),
        account: { type: 'pea' },
      },
    ];

    it('loses it once the price history covers that day', async () => {
      const { svc, written } = await makeService({
        valuation: mortgageValuation,
        holdings: held('2026-01-01'),
        balances: [],
        prices: [{ assetId: 'a-etf', date: day('2026-01-20'), price: '100' }],
        existing: [taken('2026-01-20', '0.00')],
      });
      await svc.rewriteFrom('u1', day('2026-01-20'));
      const row = (await written())[0];
      expect(row.net).toBe('1000.00');
      // A point recomputed from complete data is not a point taken during an outage,
      // and drawing it as one would be a new lie.
      expect(row.breakdown.pricing).toEqual({ unpricedHoldings: 0, asOf: '2026-01-20' });
    });

    it('regains it when the history still does not reach back that far', async () => {
      const { svc, written } = await makeService({
        valuation: mortgageValuation,
        holdings: held('2026-01-01'),
        balances: [savings('2026-01-01', '500')],
        prices: [{ assetId: 'a-etf', date: day('2026-02-10'), price: '100' }],
        existing: [taken('2026-01-20', '500.00')],
      });
      await svc.rewriteFrom('u1', day('2026-01-20'));
      const january = (await written()).find(
        (r: { date: Date }) => r.date.getTime() === day('2026-01-20').getTime(),
      )!;
      // The line was held that day and the stored prices do not reach it: the figure
      // is understated by exactly that line, and it says so.
      expect(january.net).toBe('500.00');
      expect(january.breakdown.pricing).toEqual({ unpricedHoldings: 1, asOf: null });
    });
  });
});

/**
 * The history of a line the reader declared worth nothing.
 *
 * Today's value was never in question: the valuation and the positions page have both
 * zeroed a declared line since the state existed. What is at stake is everything before
 * today. The stored prices of a dead security stop on the last day it traded, and the
 * walk answers the last price at or before each date, so without the declaration the
 * rebuilt curve holds that final price flat for every day after it: a share that fell to
 * nothing in March keeps weighing its pre-crash value through the spring, and the drop
 * appears in August, on the day the reader gets round to saying so.
 *
 * That is the whole reason the line is kept rather than deleted, so it is what the
 * tests below take a snapshot of: not the figure of today, but the figures of the days
 * in between.
 */
describe('the rebuilt curve of a line declared worthless', () => {
  const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
  const DIED = day('2026-03-10');

  const price = (assetId: string, date: string, amount: string) => ({
    assetId,
    date: day(date),
    price: amount,
  });

  /**
   * A dead share and a live ETF, side by side. The live one goes on quoting after the
   * other stopped, which is what gives the walk dates to visit in April and May: on
   * its own, a dead line stops producing dates and the whole question disappears.
   */
  const portfolio = (worthlessAt: Date | null) => ({
    valuation: mortgageValuation,
    holdings: [
      {
        assetId: 'a-dead',
        quantity: '20',
        createdAt: CREATED,
        worthlessAt,
        account: { type: 'cto' },
      },
      {
        assetId: 'a-live',
        quantity: '10',
        createdAt: CREATED,
        worthlessAt: null,
        account: { type: 'cto' },
      },
    ],
    balances: [],
    prices: [
      price('a-dead', '2026-03-09', '40'),
      price('a-dead', '2026-03-10', '40'),
      price('a-live', '2026-03-09', '100'),
      price('a-live', '2026-03-10', '100'),
      price('a-live', '2026-04-15', '110'),
      price('a-live', '2026-05-20', '120'),
    ],
  });

  const on = (rows: StoredPoint[], date: string) =>
    rows.find((r) => r.date.getTime() === day(date).getTime())!;

  it('stops valuing the line from the day it died, not the day it was declared', async () => {
    const { svc, written } = await makeService(portfolio(DIED));
    await svc.backfillForUser('u1');
    const rows = await written();

    // 9 March: both lines alive, 20 x 40 + 10 x 100 = 1800.
    expect(on(rows, '2026-03-09').gross).toBe('1800.00');
    // April and May: the ETF alone. Without the bound each of these would carry the
    // 800 EUR the dead share was worth the day before it stopped quoting, and the
    // curve would fall in August, five months after the fall it is meant to show.
    expect(on(rows, '2026-04-15').gross).toBe('1100.00');
    expect(on(rows, '2026-05-20').gross).toBe('1200.00');
  });

  it('holds the same zero as the live valuation, from the stated date on', async () => {
    // The stated day itself is already zero rather than the day after, because the
    // live valuation zeroes a declared line the moment the declaration exists: any
    // other rule would let a rewritten point of today contradict the total shown
    // beside it on the same screen.
    const { svc, written } = await makeService(portfolio(DIED));
    await svc.backfillForUser('u1');
    const rows = await written();
    expect(on(rows, '2026-03-10').gross).toBe('1000.00');
  });

  it('calls that a zero and never a missing quote', async () => {
    // The two zeros mean opposite things, here as in every other total: an unpriced
    // line is a hole that understates the point and earns it the outage mark, a
    // declared one is the point being right. Marking these days would put a caveat
    // on months of history that nothing could ever clear.
    const { svc, written } = await makeService(portfolio(DIED));
    await svc.backfillForUser('u1');
    const rows = await written();
    expect(on(rows, '2026-04-15').breakdown.pricing.unpricedHoldings).toBe(0);
    expect(on(rows, '2026-05-20').breakdown.pricing.unpricedHoldings).toBe(0);
  });

  it('lets the line weigh until it is declared', async () => {
    // The same fixture without the declaration, which is what happens on any line
    // nobody declares: the last quote held flat for ever.
    const { svc, written } = await makeService(portfolio(null));
    await svc.backfillForUser('u1');
    const rows = await written();
    expect(on(rows, '2026-04-15').gross).toBe('1900.00');
  });
});

/**
 * A docblock left behind by an insertion.
 *
 * `storeEtfHistory` was added between the paragraph explaining why `storePrices` takes
 * a currency and `storePrices` itself, so for months that paragraph opened the method
 * that has no currency parameter at all: a reader taking it at its word would have
 * looked for the caller that chooses the label of a Yahoo history, and there is none,
 * because Yahoo states it. Nothing in a build, a lint or a type check notices, since
 * a comment sits above whatever follows it and both blocks are valid syntax.
 *
 * So this anchors the paragraph to a signature that really declares the parameter it is
 * about.
 *
 * The shape itself was swept for here too, over the API and the shared package, and that
 * sweep is gone: it read the files line by line and wanted the two blocks on adjacent
 * lines, so a single blank line between them hid the pair. What it does find is as often a
 * section header, a paragraph introducing the declarations under it, which has lost
 * nothing; telling the two apart is reading what the prose means.
 */
describe('a docblock and the declaration it opens', () => {
  const src = readFileSync(join(__dirname, 'snapshots.service.ts'), 'utf8');

  it('keeps the currency paragraph on the method that takes a currency', () => {
    const anchor = 'The currency is passed in rather than assumed';
    expect(src).toContain(anchor);
    const after = src.slice(src.indexOf(anchor));
    const declaration = after.slice(after.indexOf('*/') + 2).trimStart();
    // The parameter list runs to the paren that closes the one opening it, which is not
    // the first '{' in the way: `Array<{ date: string; price: number }>` is a parameter.
    let depth = 0;
    let end = declaration.indexOf('(');
    while (end < declaration.length) {
      if (declaration[end] === '(') depth++;
      if (declaration[end] === ')' && --depth === 0) break;
      end++;
    }
    const signature = declaration.slice(0, end + 1);
    expect(signature).toMatch(/\bstorePrices\s*\(/);
    expect(signature).toMatch(/\bcurrency\s*:/);
  });
});
