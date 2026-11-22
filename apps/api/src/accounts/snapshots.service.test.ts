import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Decimal } from 'decimal.js';
import { SnapshotsService } from './snapshots.service';
import { fakePriceReads } from '../common/fake-prices';

/**
 * The three stored columns of a daily point (gross / liabilities / net) are what
 * the header's two curves are drawn from, so they are pinned on both writers:
 * the live snapshot, which copies the valuation, and the reconstruction, which
 * recomputes them from price history and past balances.
 *
 * Faux dependencies: only the reads and writes the service actually performs. The
 * price services stay unreached unless `assets` names one carrying a ticker, which
 * is what the backfill walks.
 */
function makeService(opts: {
  valuation?: unknown;
  holdings?: unknown[];
  balances?: unknown[];
  prices?: unknown[];
  trades?: unknown[];
  existing?: unknown[];
  assets?: unknown[];
  history?: unknown;
}) {
  // Small store rather than a fixed answer: the rewrite reads the days it is about to
  // drop, drops them, and then reads what is left, so a `findMany` that always answered
  // the same rows would let a rewrite that deletes nothing pass.
  const stored = [...((opts.existing ?? []) as Array<{ date: Date; reconstructed?: boolean }>)];
  type Where = { OR?: Where[]; breakdown?: unknown; date?: { gte?: Date } };
  const matches = (row: (typeof stored)[number], w: Where = {}): boolean =>
    w.OR
      ? w.OR.some((c) => matches(row, c))
      : w.breakdown
        ? row.reconstructed === true
        : !w.date?.gte || row.date >= w.date.gte;
  const where = (args: unknown) => (args as { where?: Where } | undefined)?.where;
  const prisma = {
    $executeRaw: vi.fn().mockResolvedValue(0),
    $transaction: (fn: (tx: unknown) => unknown) => fn(prisma),
    netWorthSnapshot: {
      upsert: vi.fn().mockResolvedValue({}),
      deleteMany: vi.fn().mockImplementation((args: unknown) => {
        for (let i = stored.length - 1; i >= 0; i--) {
          if (matches(stored[i]!, where(args))) stored.splice(i, 1);
        }
        return Promise.resolve({});
      }),
      findMany: vi
        .fn()
        .mockImplementation((args: unknown) =>
          Promise.resolve(stored.filter((r) => matches(r, where(args)))),
        ),
      createMany: vi.fn().mockResolvedValue({}),
    },
    asset: { findMany: vi.fn().mockResolvedValue(opts.assets ?? []) },
    holding: { findMany: vi.fn().mockResolvedValue(opts.holdings ?? []) },
    manualBalance: { findMany: vi.fn().mockResolvedValue(opts.balances ?? []) },
    $queryRaw: vi.fn().mockImplementation(fakePriceReads(opts.prices ?? [])),
    priceHistory: {
      findMany: vi.fn().mockImplementation((args: unknown) => {
        const gte = where(args)?.date?.gte;
        const rows = (opts.prices ?? []) as Array<{ date: Date }>;
        return Promise.resolve(gte ? rows.filter((r) => r.date >= gte) : rows);
      }),
      createMany: vi.fn().mockResolvedValue({}),
    },
    trade: { findMany: vi.fn().mockResolvedValue(opts.trades ?? []) },
  };
  const valuation = { computeForUser: vi.fn().mockResolvedValue(opts.valuation) };
  const price = { getBinanceDailyEur: vi.fn(), getMarketChartEur: vi.fn() };
  const etfPrice = { getHistory: vi.fn().mockResolvedValue(opts.history) };
  const svc = new SnapshotsService(
    prisma as never,
    valuation as never,
    price as never,
    etfPrice as never,
  );
  return { svc, prisma, etfPrice, price };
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

/** Older than the deepest price series, for the cases about how far a curve reaches. */
const DEEP = day('2019-01-01');

describe('SnapshotsService.runForUser', () => {
  it("writes the three columns of the day's valuation", async () => {
    const { svc, prisma } = makeService({ valuation: mortgageValuation });
    await svc.runForUser('u1');
    const args = prisma.netWorthSnapshot.upsert.mock.calls[0]![0];
    expect(args.create).toMatchObject({
      userId: 'u1',
      gross: '320000.00',
      liabilities: '180000.00',
      net: '140000.00',
    });
    // Same three columns on the update branch: a day re-run must not leave a
    // stale column behind.
    expect(args.update).toMatchObject({
      gross: '320000.00',
      liabilities: '180000.00',
      net: '140000.00',
    });
  });

  it('groups the accounts by category, loan included, to the cent', async () => {
    const { svc, prisma } = makeService({ valuation: mortgageValuation });
    await svc.runForUser('u1');
    const { breakdown } = prisma.netWorthSnapshot.upsert.mock.calls[0]![0].create;
    expect(breakdown.byCat).toEqual({
      immobilier: '300000.00',
      livret: '20000.00',
      passif: '-180000.00',
    });
  });

  it('records zeros for an empty portfolio', async () => {
    const { svc, prisma } = makeService({
      valuation: {
        netWorth: { gross: '0.00', liabilities: '0.00', net: '0.00' },
        allocation: [],
        accounts: [],
      },
    });
    await svc.runForUser('u1');
    const { create } = prisma.netWorthSnapshot.upsert.mock.calls[0]![0];
    expect(create).toMatchObject({ gross: '0.00', liabilities: '0.00', net: '0.00' });
    expect(create.breakdown.byCat).toEqual({});
  });

  it('writes one point per reader per day', async () => {
    const { svc, prisma } = makeService({ valuation: mortgageValuation });
    await svc.runForUser('u1');
    const { where } = prisma.netWorthSnapshot.upsert.mock.calls[0]![0];
    expect(where.userId_date.userId).toBe('u1');
    // UTC midnight, so a point is never written twice for one calendar day.
    expect(where.userId_date.date.toISOString()).toMatch(/T00:00:00\.000Z$/);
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
        quantity: new Decimal('10'),
        createdAt: CREATED,
        account: { type: 'pea' },
      },
    ],
    balances: [
      {
        accountId: 'acc-house',
        date: day('2026-07-01'),
        balance: new Decimal('300000'),
        account: { type: 'real_estate' },
      },
      {
        accountId: 'acc-loan',
        date: day('2026-07-01'),
        balance: new Decimal('180000'),
        account: { type: 'loan' },
      },
    ],
    prices: [
      { assetId: 'a-etf', date: day('2026-07-19'), price: new Decimal('150') },
      { assetId: 'a-etf', date: day('2026-07-20'), price: new Decimal('160') },
    ],
  });

  const rowsOf = (prisma: ReturnType<typeof makeService>['prisma']) =>
    prisma.netWorthSnapshot.createMany.mock.calls.flatMap((c) => c[0].data);

  it('splits gross from liabilities instead of writing gross = net', async () => {
    const { svc, prisma } = makeService(fixtures());
    const res = await svc.backfillForUser('u1');
    expect(res.points).toBe(2);
    const [first] = rowsOf(prisma);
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
    const { svc, prisma } = makeService(fixtures());
    await svc.backfillForUser('u1');
    for (const row of rowsOf(prisma)) {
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
    const { svc, prisma } = makeService({
      ...fixtures(),
      holdings: [
        {
          accountId: 'acc-pea',
          assetId: 'a-etf',
          quantity: new Decimal('10'),
          createdAt: CREATED,
          account: { type: 'pea' },
        },
      ],
    });
    await svc.backfillForUser('u1');
    const [first, second] = rowsOf(prisma);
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
    const { svc, prisma } = makeService(fixtures());
    await svc.backfillForUser('u1');
    const rows = rowsOf(prisma);
    expect(rows.map((r: { net: string }) => r.net)).toEqual(['121500.00', '121600.00']);
  });

  it('respects the quantity really held on the date, when lots exist', async () => {
    const { svc, prisma } = makeService({
      ...fixtures(),
      trades: [
        { assetId: 'a-etf', date: day('2026-07-20'), side: 'buy', quantity: new Decimal('10') },
      ],
    });
    await svc.backfillForUser('u1');
    const rows = rowsOf(prisma);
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
    const { svc, prisma } = makeService({
      valuation: mortgageValuation,
      holdings: [
        {
          assetId: 'a-etf',
          quantity: new Decimal('10'),
          createdAt: CREATED,
          account: { type: 'pea' },
        },
        // The very same asset, held a second time on another account.
        {
          assetId: 'a-etf',
          quantity: new Decimal('3'),
          createdAt: CREATED,
          account: { type: 'cto' },
        },
        // Priced only from the 21st: worth nothing on the earlier dates, not skipped.
        {
          assetId: 'a-late',
          quantity: new Decimal('2'),
          createdAt: CREATED,
          account: { type: 'cto' },
        },
      ],
      balances: [],
      prices: [
        { assetId: 'a-etf', date: day('2026-07-19'), price: new Decimal('150') },
        { assetId: 'a-etf', date: day('2026-07-20'), price: new Decimal('160') },
        { assetId: 'a-etf', date: day('2026-07-21'), price: new Decimal('170') },
        { assetId: 'a-late', date: day('2026-07-21'), price: new Decimal('50') },
      ],
      // The 20th is already recorded, so that date is skipped mid-walk.
      existing: [{ date: day('2026-07-20') }],
    });
    await svc.backfillForUser('u1');
    const rows = rowsOf(prisma);
    // 19th: 13 x 150 = 1950. 21st: 13 x 170 + 2 x 50 = 2310.
    expect(rows.map((r: { date: Date; net: string }) => [r.date, r.net])).toEqual([
      [day('2026-07-19'), '1950.00'],
      [day('2026-07-21'), '2310.00'],
    ]);
  });

  it('adds up the lots as the dates advance, sales included', async () => {
    const { svc, prisma } = makeService({
      valuation: mortgageValuation,
      holdings: [
        {
          assetId: 'a-etf',
          quantity: new Decimal('10'),
          createdAt: CREATED,
          account: { type: 'pea' },
        },
      ],
      balances: [],
      prices: [
        { assetId: 'a-etf', date: day('2026-07-19'), price: new Decimal('100') },
        { assetId: 'a-etf', date: day('2026-07-20'), price: new Decimal('100') },
        { assetId: 'a-etf', date: day('2026-07-21'), price: new Decimal('100') },
      ],
      trades: [
        { assetId: 'a-etf', date: day('2026-07-19'), side: 'buy', quantity: new Decimal('10') },
        { assetId: 'a-etf', date: day('2026-07-20'), side: 'buy', quantity: new Decimal('5') },
        { assetId: 'a-etf', date: day('2026-07-21'), side: 'sell', quantity: new Decimal('12') },
      ],
    });
    await svc.backfillForUser('u1');
    const rows = rowsOf(prisma);
    // 10, then 15, then 3 units at 100 each.
    expect(rows.map((r: { net: string }) => r.net)).toEqual(['1000.00', '1500.00', '300.00']);
  });

  it('does not overwrite a point already recorded', async () => {
    const { svc, prisma } = makeService({ ...fixtures(), existing: [{ date: day('2026-07-19') }] });
    const res = await svc.backfillForUser('u1');
    expect(res.points).toBe(1);
    expect(rowsOf(prisma)[0].date).toEqual(day('2026-07-20'));
  });

  it('refills the missing days only between 1900 and today, whatever the stored points say', async () => {
    const { svc, prisma } = makeService({
      ...fixtures(),
      existing: [{ date: day('1800-01-01') }, { date: day('2200-01-01') }],
    });
    await svc.backfillForUser('u1');
    const written = rowsOf(prisma).map((r: { date: Date }) => r.date.getTime());
    expect(Math.min(...written)).toBeGreaterThanOrEqual(day('1900-01-01').getTime());
    expect(Math.max(...written)).toBeLessThan(Date.now());
  });

  it('writes a walk from 1900 in batches of at most 1 000 rows', async () => {
    const f = fixtures();
    const { svc, prisma } = makeService({
      ...f,
      balances: [{ ...f.balances[0]!, date: day('1900-01-01') }],
      existing: [{ date: day('1900-01-01') }, { date: day('2026-07-01') }],
    });
    const res = await svc.backfillForUser('u1');
    const sizes: number[] = prisma.netWorthSnapshot.createMany.mock.calls.map(
      (c) => c[0].data.length,
    );
    expect(sizes.length).toBeGreaterThan(40);
    expect(Math.max(...sizes)).toBe(1_000);
    expect(res.points).toBe(sizes.reduce((a, b) => a + b, 0));
  });

  it("writes how many lines of the point rest on today's quantity", async () => {
    // The reader of the history cannot tell afterwards: a rebuilt point looks exactly
    // like a live one. Only the writer knows which lines it had to assume, so it
    // records the count with the figure.
    const { svc, prisma } = makeService(fixtures());
    await svc.backfillForUser('u1');
    for (const row of rowsOf(prisma)) {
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
          quantity: new Decimal('2'),
          createdAt: CREATED,
          account: { type: 'crypto' },
        },
      ],
      prices: [
        ...fixtures().prices,
        { assetId: 'a-coin', date: day('2026-07-20'), price: new Decimal('90') },
      ],
    });

    it('names the security, counts the points and gives the stretch', async () => {
      const { svc } = makeService(withLateCoin());
      const res = await svc.backfillForUser('u1');
      expect(res.unavailable).toEqual([]);
      expect(res.unpriced).toEqual([
        { asset: 'Gnosis', points: 1, from: '2026-07-19', to: '2026-07-19' },
      ]);
    });

    it('says nothing when every rebuilt point was complete', async () => {
      const { svc } = makeService(fixtures());
      expect((await svc.backfillForUser('u1')).unpriced).toEqual([]);
    });

    it('leaves out a day whose point was never written', async () => {
      // The 19th is already recorded, so the walk skips it: a mark the reader cannot
      // see is not a mark this report may claim.
      const { svc } = makeService({ ...withLateCoin(), existing: [{ date: day('2026-07-19') }] });
      expect((await svc.backfillForUser('u1')).unpriced).toEqual([]);
    });
  });

  it('does not count a quantity coming from the lots as assumed', async () => {
    const { svc, prisma } = makeService({
      ...fixtures(),
      trades: [
        { assetId: 'a-etf', date: day('2026-07-20'), side: 'buy', quantity: new Decimal('10') },
      ],
    });
    await svc.backfillForUser('u1');
    const rows = rowsOf(prisma);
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
      dates.map((d) => ({ assetId: 'a-etf', date: day(d), price: new Decimal('100') }));

    it('draws nothing before the line was created', async () => {
      const { svc, prisma } = makeService({
        valuation: mortgageValuation,
        holdings: [
          {
            assetId: 'a-etf',
            quantity: new Decimal('10'),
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
      expect(rowsOf(prisma).map((r: { date: Date }) => r.date)).toEqual([
        day('2026-07-20'),
        day('2026-07-21'),
      ]);
    });

    it('gives its past back to the reader who states an entry date', async () => {
      // The migrant: a portfolio held since before this install, typed in today. The
      // bound alone would cost them every year of it, which is why the field exists.
      const { svc, prisma } = makeService({
        valuation: mortgageValuation,
        holdings: [
          {
            assetId: 'a-etf',
            quantity: new Decimal('10'),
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
      expect(rowsOf(prisma)[0].date).toEqual(day('2026-07-19'));
    });

    it('does not count a line not yet entered as assumed', async () => {
      // It did not weigh zero that day: it was not there. A line counted before it
      // existed would put a caveat on a point it had nothing to do with.
      const { svc, prisma } = makeService({
        valuation: mortgageValuation,
        holdings: [
          {
            assetId: 'a-etf',
            quantity: new Decimal('10'),
            createdAt: day('2026-07-20'),
            account: { type: 'pea' },
          },
        ],
        balances: [
          {
            accountId: 'acc-house',
            date: day('2026-07-01'),
            balance: new Decimal('300000'),
            account: { type: 'real_estate' },
          },
        ],
        prices: priced(['2026-07-19', '2026-07-20']),
      });
      await svc.backfillForUser('u1');
      const rows = rowsOf(prisma);
      expect(rows[0].breakdown.quantities).toEqual({ assumed: 0, dated: 0 });
      expect(rows[0].net).toBe('300000.00');
      expect(rows[1].breakdown.quantities).toEqual({ assumed: 1, dated: 0 });
      expect(rows[1].net).toBe('301000.00');
    });

    it('lets a line with dated lots start at its first lot, not at its creation', async () => {
      // A line restored from a backup carries lots that prove when it was held and a
      // `createdAt` that is the day of the restore. Bounding it there would throw away
      // the very history the lots prove, so the bound leaves lot-bearing lines alone.
      const { svc, prisma } = makeService({
        valuation: mortgageValuation,
        holdings: [
          {
            assetId: 'a-etf',
            quantity: new Decimal('10'),
            createdAt: day('2026-07-21'),
            account: { type: 'pea' },
          },
        ],
        balances: [],
        prices: priced(['2026-07-19', '2026-07-20', '2026-07-21']),
        trades: [
          { assetId: 'a-etf', date: day('2026-07-19'), side: 'buy', quantity: new Decimal('10') },
        ],
      });
      const res = await svc.backfillForUser('u1');
      expect(res.points).toBe(3);
      expect(rowsOf(prisma)[0].date).toEqual(day('2026-07-19'));
    });
  });

  it('does not count a dated balance as assumed', async () => {
    // A history made of dated manual balances is exact: the reader stated a figure
    // for a date, and the reconstruction uses that date. Nothing to warn about.
    const { svc, prisma } = makeService({ ...fixtures(), holdings: [] });
    await svc.backfillForUser('u1');
    for (const row of rowsOf(prisma)) {
      expect(row.breakdown.quantities).toEqual({ assumed: 0, dated: 0 });
    }
  });

  it('clears its own points first, before recomputing them', async () => {
    const { svc, prisma } = makeService(fixtures());
    await svc.backfillForUser('u1');
    expect(prisma.netWorthSnapshot.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1', breakdown: { path: ['reconstructed'], equals: true } },
    });
    expect(rowsOf(prisma)[0].breakdown.reconstructed).toBe(true);
  });

  it('rebuilds nothing without a price history', async () => {
    const { svc, prisma } = makeService({ ...fixtures(), prices: [] });
    const res = await svc.backfillForUser('u1');
    expect(res.points).toBe(0);
    expect(prisma.netWorthSnapshot.createMany).not.toHaveBeenCalled();
  });

  // Someone underwater has a history like anyone else. A guard reading `net.lte(0)`
  // throws those dates away and starts their curve the day they surfaced, while the
  // live daily point records their net as it is.
  it('writes the points of a negative net worth', async () => {
    const { svc, prisma } = makeService({
      ...fixtures(),
      // The mortgage without the house it paid for: 1 500 of ETF against
      // 180 000 owed.
      balances: [
        {
          accountId: 'acc-loan',
          date: day('2026-07-01'),
          balance: new Decimal('180000'),
          account: { type: 'loan' },
        },
      ],
    });
    const res = await svc.backfillForUser('u1');
    expect(res.points).toBe(2);
    // 10 x 150 of assets against 180 000 owed: the three columns stay honest.
    expect(rowsOf(prisma)[0]).toMatchObject({
      gross: '1500.00',
      liabilities: '180000.00',
      net: '-178500.00',
    });
  });

  // What the guard is actually there for: a date the price history reaches but
  // where nothing is held and no balance is known carries no information.
  it('skips a date with nothing to record', async () => {
    const { svc, prisma } = makeService({
      ...fixtures(),
      holdings: [
        {
          assetId: 'a-etf',
          quantity: new Decimal('0'),
          createdAt: CREATED,
          account: { type: 'pea' },
        },
      ],
      balances: [],
    });
    const res = await svc.backfillForUser('u1');
    expect(res.points).toBe(0);
    expect(prisma.netWorthSnapshot.createMany).not.toHaveBeenCalled();
  });

  // A net of exactly zero off real assets and real debts is a real point, not an
  // empty one, and the columns say so.
  it('writes a point whose net lands exactly on zero', async () => {
    const { svc, prisma } = makeService({
      ...fixtures(),
      holdings: [],
      balances: [
        {
          accountId: 'acc-house',
          date: day('2026-07-01'),
          balance: new Decimal('180000'),
          account: { type: 'real_estate' },
        },
        {
          accountId: 'acc-loan',
          date: day('2026-07-01'),
          balance: new Decimal('180000'),
          account: { type: 'loan' },
        },
      ],
    });
    await svc.backfillForUser('u1');
    expect(rowsOf(prisma)[0]).toMatchObject({
      gross: '180000.00',
      liabilities: '180000.00',
      net: '0.00',
    });
  });

  it('counts a loan balance as a debt, whatever its sign', async () => {
    const f = fixtures();
    const { svc, prisma } = makeService({
      ...f,
      balances: f.balances.map((b) =>
        b.account.type === 'loan' ? { ...b, balance: new Decimal('-180000') } : b,
      ),
    });
    await svc.backfillForUser('u1');
    expect(rowsOf(prisma)[0]).toMatchObject({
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
  const storedCurrencies = (prisma: ReturnType<typeof makeService>['prisma']) => [
    ...new Set(
      prisma.priceHistory.createMany.mock.calls.flatMap((c) => c[0].data).map((r) => r.currency),
    ),
  ];

  it('writes a euro quote under EUR', async () => {
    const { svc, prisma } = makeService({
      valuation: mortgageValuation,
      assets: etfAsset,
      history: { currency: 'EUR', points: twoCloses },
    });
    await svc.backfillForUser('u1');
    expect(storedCurrencies(prisma)).toEqual(['EUR']);
  });

  it('writes a dollar quote under USD, and not under EUR', async () => {
    const { svc, prisma } = makeService({
      valuation: mortgageValuation,
      assets: [{ id: 'a-etf', kind: 'stock', ticker: 'FRUI', coingeckoId: null }],
      history: { currency: 'USD', points: twoCloses },
    });
    await svc.backfillForUser('u1');
    expect(storedCurrencies(prisma)).toEqual(['USD']);
  });

  // A London listing quoted in pence is the loudest case: taken for euros, the
  // number is out by a factor of about a hundred.
  it('writes a pence quote under GBp', async () => {
    const { svc, prisma } = makeService({
      valuation: mortgageValuation,
      assets: [{ id: 'a-etf', kind: 'etf', ticker: 'BSSL.L', coingeckoId: null }],
      history: { currency: 'GBp', points: twoCloses },
    });
    await svc.backfillForUser('u1');
    expect(storedCurrencies(prisma)).toEqual(['GBp']);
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
  const storedDates = (prisma: ReturnType<typeof makeService>['prisma']) =>
    prisma.priceHistory.createMany.mock.calls.flatMap((c) =>
      (c[0].data as Array<{ date: Date }>).map((r) => r.date.toISOString().slice(0, 10)),
    );

  it('keeps the whole depth Binance served, without going back to CoinGecko', async () => {
    const { svc, prisma, price } = makeService({ valuation: mortgageValuation, assets: btc });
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
    expect(storedDates(prisma)).toEqual(['2019-01-01', '2026-07-20']);
    expect(res.unavailable).toEqual([]);
  });

  it('names Binance when it is down, while falling back on the 365 days', async () => {
    const { svc, price } = makeService({ valuation: mortgageValuation, assets: btc });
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
    const { svc, price } = makeService({ valuation: mortgageValuation, assets: btc });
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
    const { svc, prisma } = makeService({
      valuation: mortgageValuation,
      holdings: [
        // Held since before the deepest series: the bound on a line without dated lots
        // is not what this case is about, and it must not be what decides its answer.
        {
          assetId: 'a-btc',
          quantity: new Decimal('1'),
          createdAt: DEEP,
          account: { type: 'crypto' },
        },
        {
          assetId: 'a-doge',
          quantity: new Decimal('100'),
          createdAt: DEEP,
          account: { type: 'crypto' },
        },
      ],
      balances: [],
      prices: [
        // Six years deep, the way a Binance pair comes back.
        { assetId: 'a-btc', date: day('2020-01-03'), price: new Decimal('6000') },
        { assetId: 'a-btc', date: day('2026-07-20'), price: new Decimal('60000') },
        // One year deep, the way CoinGecko's free tier comes back.
        { assetId: 'a-doge', date: day('2026-07-20'), price: new Decimal('0.2') },
      ],
    });
    await svc.backfillForUser('u1');
    const rows = prisma.netWorthSnapshot.createMany.mock.calls[0]![0].data;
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
    balance: new Decimal(balance),
    account: { type: 'savings' },
  });

  /** A stored point as it was taken, with the figure it was taken from. */
  const taken = (date: string, net: string, reconstructed = false) => ({
    date: day(date),
    net,
    reconstructed,
  });

  const rowsOf = (prisma: ReturnType<typeof makeService>['prisma']) =>
    prisma.netWorthSnapshot.createMany.mock.calls[0]?.[0].data ?? [];

  it('recomputes the points taken after the corrected date, and leaves the others', async () => {
    const { svc, prisma } = makeService({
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
    expect(rowsOf(prisma).map((r: { date: Date; net: string }) => [r.date, r.net])).toEqual([
      [day('2026-01-20'), '2000.00'],
      [day('2026-01-25'), '2000.00'],
    ]);
    expect(prisma.netWorthSnapshot.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1', date: { gte: day('2026-01-15') } },
    });
  });

  it('reaches a history made of dated balances, without a single quote', async () => {
    // The reader with two current accounts and no security at all. Their whole history
    // is live points and the price table is empty, so a rewrite that only walked the
    // dates it has prices for would silently do nothing for them.
    const { svc, prisma } = makeService({
      valuation: mortgageValuation,
      holdings: [],
      balances: [savings('2026-01-10', '1000')],
      prices: [],
      existing: [taken('2026-02-01', '999.00')],
    });
    const res = await svc.rewriteFrom('u1', day('2026-01-10'));
    expect(res.rewritten).toBe(1);
    expect(rowsOf(prisma)[0].net).toBe('1000.00');
  });

  it('deletes a point nothing is left of rather than leaving it wrong', async () => {
    // The balance the point rested on has been deleted: recomputing it gives nothing,
    // and writing nothing back is what leaves no stale figure behind.
    const { svc, prisma } = makeService({
      valuation: mortgageValuation,
      holdings: [],
      balances: [],
      prices: [],
      existing: [taken('2026-02-01', '999.00')],
    });
    const res = await svc.rewriteFrom('u1', day('2026-01-01'));
    expect(res.rewritten).toBe(1);
    expect(rowsOf(prisma)).toEqual([]);
    expect(prisma.netWorthSnapshot.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1', date: { gte: day('2026-01-01') } },
    });
  });

  it('walks only from the corrected day, on the quote each line stood on then', async () => {
    // A write dated today must not rebuild years of points nothing about it changed.
    const { svc, prisma } = makeService({
      valuation: mortgageValuation,
      holdings: [
        {
          accountId: 'acc-pea',
          assetId: 'a-etf',
          quantity: new Decimal('10'),
          createdAt: day('2026-01-01'),
          account: { type: 'pea' },
        },
      ],
      balances: [],
      prices: [
        { assetId: 'a-etf', date: day('2026-01-05'), price: new Decimal('100') },
        { assetId: 'a-etf', date: day('2026-01-20'), price: new Decimal('110') },
      ],
      existing: [taken('2026-01-05', '1000.00', true), taken('2026-01-16', '0.00')],
    });
    await svc.rewriteFrom('u1', day('2026-01-15'));
    expect(
      rowsOf(prisma).map((r: { date: Date; net: string; breakdown: { pricing: unknown } }) => [
        r.date,
        r.net,
        r.breakdown.pricing,
      ]),
    ).toEqual([
      [day('2026-01-16'), '1000.00', { unpricedHoldings: 0, asOf: '2026-01-05' }],
      [day('2026-01-20'), '1100.00', { unpricedHoldings: 0, asOf: '2026-01-20' }],
    ]);
    expect(prisma.priceHistory.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ date: { gte: day('2026-01-15') } }),
      }),
    );
  });

  it('touches nothing when the correction precedes no point', async () => {
    const { svc } = makeService({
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
        quantity: new Decimal('10'),
        createdAt: day(createdAt),
        account: { type: 'pea' },
      },
    ];

    it('loses it once the price history covers that day', async () => {
      const { svc, prisma } = makeService({
        valuation: mortgageValuation,
        holdings: held('2026-01-01'),
        balances: [],
        prices: [{ assetId: 'a-etf', date: day('2026-01-20'), price: new Decimal('100') }],
        existing: [taken('2026-01-20', '0.00')],
      });
      await svc.rewriteFrom('u1', day('2026-01-20'));
      const row = rowsOf(prisma)[0];
      expect(row.net).toBe('1000.00');
      // A point recomputed from complete data is not a point taken during an outage,
      // and drawing it as one would be a new lie.
      expect(row.breakdown.pricing).toEqual({ unpricedHoldings: 0, asOf: '2026-01-20' });
    });

    it('regains it when the history still does not reach back that far', async () => {
      const { svc, prisma } = makeService({
        valuation: mortgageValuation,
        holdings: held('2026-01-01'),
        balances: [savings('2026-01-01', '500')],
        prices: [{ assetId: 'a-etf', date: day('2026-02-10'), price: new Decimal('100') }],
        existing: [taken('2026-01-20', '500.00')],
      });
      await svc.rewriteFrom('u1', day('2026-01-20'));
      const january = rowsOf(prisma).find(
        (r: { date: Date }) => r.date.getTime() === day('2026-01-20').getTime(),
      );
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
    price: new Decimal(amount),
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
        quantity: new Decimal('20'),
        createdAt: CREATED,
        worthlessAt,
        account: { type: 'cto' },
      },
      {
        assetId: 'a-live',
        quantity: new Decimal('10'),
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

  const rowsOf = (prisma: ReturnType<typeof makeService>['prisma']) =>
    prisma.netWorthSnapshot.createMany.mock.calls[0]![0].data as Array<{
      date: Date;
      gross: string;
      breakdown: { pricing: { unpricedHoldings: number } };
    }>;

  const on = (prisma: ReturnType<typeof makeService>['prisma'], date: string) =>
    rowsOf(prisma).find((r) => r.date.getTime() === day(date).getTime())!;

  it('stops valuing the line from the day it died, not the day it was declared', async () => {
    const { svc, prisma } = makeService(portfolio(DIED));
    await svc.backfillForUser('u1');

    // 9 March: both lines alive, 20 x 40 + 10 x 100 = 1800.
    expect(on(prisma, '2026-03-09').gross).toBe('1800.00');
    // April and May: the ETF alone. Without the bound each of these would carry the
    // 800 EUR the dead share was worth the day before it stopped quoting, and the
    // curve would fall in August, five months after the fall it is meant to show.
    expect(on(prisma, '2026-04-15').gross).toBe('1100.00');
    expect(on(prisma, '2026-05-20').gross).toBe('1200.00');
  });

  it('holds the same zero as the live valuation, from the stated date on', async () => {
    // The stated day itself is already zero rather than the day after, because the
    // live valuation zeroes a declared line the moment the declaration exists: any
    // other rule would let a rewritten point of today contradict the total shown
    // beside it on the same screen.
    const { svc, prisma } = makeService(portfolio(DIED));
    await svc.backfillForUser('u1');
    expect(on(prisma, '2026-03-10').gross).toBe('1000.00');
  });

  it('calls that a zero and never a missing quote', async () => {
    // The two zeros mean opposite things, here as in every other total: an unpriced
    // line is a hole that understates the point and earns it the outage mark, a
    // declared one is the point being right. Marking these days would put a caveat
    // on months of history that nothing could ever clear.
    const { svc, prisma } = makeService(portfolio(DIED));
    await svc.backfillForUser('u1');
    expect(on(prisma, '2026-04-15').breakdown.pricing.unpricedHoldings).toBe(0);
    expect(on(prisma, '2026-05-20').breakdown.pricing.unpricedHoldings).toBe(0);
  });

  it('lets the line weigh until it is declared', async () => {
    // The same fixture without the declaration, which is what happens on any line
    // nobody declares: the last quote held flat for ever.
    const { svc, prisma } = makeService(portfolio(null));
    await svc.backfillForUser('u1');
    expect(on(prisma, '2026-04-15').gross).toBe('1900.00');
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
