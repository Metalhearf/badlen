import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { Decimal } from 'decimal.js';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { DashboardService } from './dashboard.service';
import { overWindow } from './period-param';

const USER = 'user-1';

/**
 * The current valuation, a double: the service reads it and the stored points, nothing
 * else of the whole wealth. Values are the `mortgage` shape of the comprehension review: a
 * 240 000 home, a 123 323,87 loan and a current account, so gross and net are two clearly
 * different numbers.
 */
function valuation() {
  return {
    computeForUser: vi.fn().mockResolvedValue({
      netWorth: { gross: '260500.00', liabilities: '123323.87', net: '137176.13' },
      allocation: [{ assetClass: 'real_estate', valueEur: '240000.00', pct: 92.13 }],
      accounts: [
        {
          id: 'a1',
          type: 'real_estate',
          assetClass: 'real_estate',
          valueEur: '240000.00',
          priceAsOf: null,
          pricedHoldings: 0,
          unpricedHoldings: 0,
        },
        {
          id: 'a2',
          type: 'checking',
          assetClass: 'cash',
          valueEur: '20500.00',
          priceAsOf: null,
          pricedHoldings: 0,
          unpricedHoldings: 0,
        },
        {
          id: 'a3',
          type: 'loan',
          assetClass: 'real_estate',
          valueEur: '-123323.87',
          priceAsOf: null,
          pricedHoldings: 0,
          unpricedHoldings: 0,
        },
        // The securities account the `investissement` band of the `ytd()` history below
        // is made of. The variation cases need it because the lots that may be
        // subtracted from a pot are now read off the very accounts the headline beside
        // the pill was summed from, rather than off a list of types built from the
        // category names: the two answer alike on a real reader and only a fixture can
        // carry a band with no account under it.
        {
          id: 'a4',
          type: 'cto',
          assetClass: 'equities',
          valueEur: '90183.40',
          priceAsOf: null,
          pricedHoldings: 0,
          unpricedHoldings: 0,
        },
      ],
      pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
    }),
  };
}

/** A stored point, a dated lot and a typed balance, as the database holds them. */
type Point = ReturnType<typeof snap>;
type Lot = ReturnType<typeof buy>;
type Cash = { accountId: string; date: Date; balance: Decimal; changeKind: string | null };

/**
 * The reader's book in the database: the accounts the valuation states, the quoted line
 * of the securities account and beside it one nothing quotes, and the points, the lots and
 * the typed cash beside the securities account's lines that the case gives.
 */
async function world(
  snapshots: Point[],
  trades: Lot[] = [],
  balances: Cash[] = [],
): Promise<{ svc: DashboardService; db: TestDatabase }> {
  const db = await emptyDatabase();
  await db.seed('User', [{ id: USER, email: 'u@example.test', username: 'u', passwordHash: 'x' }]);
  await db.seed('Account', [
    { id: 'a1', userId: USER, name: 'Maison', type: 'real_estate' },
    { id: 'a2', userId: USER, name: 'Courant', type: 'checking' },
    { id: 'a3', userId: USER, name: 'Prêt', type: 'loan' },
    { id: 'a4', userId: USER, name: 'CTO', type: 'cto' },
  ]);
  await db.seed('Asset', [
    { id: 'etf', userId: USER, name: 'ETF', kind: 'etf' },
    { id: 'unquoted', userId: USER, name: 'Unquoted', kind: 'etf' },
  ]);
  await db.seed('Holding', [
    { accountId: 'a4', assetId: 'etf', quantity: '1' },
    { accountId: 'a4', assetId: 'unquoted', quantity: '1' },
  ]);
  await db.seed('PriceHistory', [{ assetId: 'etf', date: new Date('2026-08-06'), price: '100' }]);
  await seedPoints(db, snapshots);
  await db.seed(
    'Trade',
    trades.map((t) => ({
      ...t,
      userId: USER,
      quantity: '1',
      unitPrice: t.amount.toString(),
      amount: t.amount.toString(),
    })),
  );
  await db.seed(
    'ManualBalance',
    balances.map((b) => ({ ...b, balance: b.balance.toString() })),
  );
  // The per-account decomposition is off unless a screen asks for it, and no test here
  // asks: `build` is called with three arguments throughout, so this collaborator is
  // never reached. Handed in all the same, because a constructor argument left off is a
  // service that works until the day one of these cases turns the flag on.
  return {
    svc: new DashboardService(valuation() as never, db.db, composition() as never),
    db,
  };
}

async function seedPoints(db: TestDatabase, snapshots: Point[]) {
  await db.seed(
    'NetWorthSnapshot',
    snapshots.map((p) => ({
      ...p,
      userId: USER,
      gross: p.gross.toString(),
      liabilities: p.liabilities.toString(),
      net: p.net.toString(),
    })),
  );
}

async function makeService(snapshots: Point[], trades: Lot[] = [], balances: Cash[] = []) {
  return (await world(snapshots, trades, balances)).svc;
}

/** The statements that read the lots, which a pot that dates no flow never sends. */
const lotReads = (db: TestDatabase) =>
  db.statements().filter((q) => q.includes('FROM "public"."Trade"'));

/**
 * An account-performance service that would answer, if anything asked it.
 *
 * Two questions reach it. `compositionOf` is the per-account decomposition, off unless a
 * screen asks for it. `curveOfCategories` is the days of a filter the stored points cannot
 * be read as a figure for, and no fixture above reaches it: `storedHistoryFits` is asked
 * of the reader's own accounts, and none of these is a share of paper real estate. The
 * last describe of this file is the one that holds such a reader.
 */
const composition = () => ({
  compositionOf: vi.fn().mockResolvedValue(null),
  curveOfCategories: vi.fn().mockResolvedValue([]),
  securedDebtOf: vi.fn().mockResolvedValue(null),
});

/** A dated lot as the service selects it: its line, the day, the direction and the amount. */
const buy = (date: string, amount: string, assetId = 'etf') => ({
  accountId: 'a4',
  assetId,
  date: new Date(`${date}T00:00:00.000Z`),
  side: 'buy',
  amount: new Decimal(amount),
});
const sell = (date: string, amount: string) => ({ ...buy(date, amount), side: 'sell' });

const snap = (date: string, gross: number, liabilities: number, byCat: Record<string, string>) => ({
  date: new Date(`${date}T00:00:00.000Z`),
  gross: new Decimal(gross),
  liabilities: new Decimal(liabilities),
  net: new Decimal(gross - liabilities),
  breakdown: { byCat },
});

const history = () => [
  snap('2026-02-28', 252000, 128000, { immobilier: '234000.00', courant: '18000.00' }),
  snap('2026-06-30', 258800, 124400, { immobilier: '238800.00', courant: '20000.00' }),
  snap('2026-07-29', 260500, 123323.87, { immobilier: '240000.00', courant: '20500.00' }),
];

describe('DashboardService.build', () => {
  // The net value copied into the gross field of every point makes switching the header
  // to "gross" change the headline to a number the curve underneath never reaches, while
  // the curve does not move a pixel.
  it('serves the stored gross column, not a second copy of the net one', async () => {
    const res = await (await makeService(history())).build('user-1', overWindow('all'), null);

    expect(res.series.map((s) => s.net)).toEqual(['124000', '134400', '137176.13']);
    expect(res.series.map((s) => s.gross)).toEqual(['252000', '258800', '260500']);
    // The headline for each mode is the end of the matching curve.
    expect(res.series[res.series.length - 1]!.gross).toBe(res.netWorth.gross.replace('.00', ''));
  });

  // The other half of the same shape: a change pill computed on the net series whatever
  // the header is showing.
  it('computes one change per curve so the pill matches what is drawn', async () => {
    const res = await (await makeService(history())).build('user-1', overWindow('all'), null);

    expect(res.change).toMatchObject({ startValue: '124000', endValue: '137176.13' });
    expect(res.change!.pct).toBeCloseTo(10.63, 2);
    expect(res.changeGross).toMatchObject({ startValue: '252000', endValue: '260500' });
    expect(res.changeGross!.pct).toBeCloseTo(3.37, 2);
  });

  it('reads a selected category off the breakdown, where gross and net are one number', async () => {
    const res = await (
      await makeService(history())
    ).build('user-1', overWindow('all'), ['immobilier']);

    expect(res.series.map((s) => s.net)).toEqual(['234000.00', '238800.00', '240000.00']);
    expect(res.series.map((s) => s.gross)).toEqual(['234000.00', '238800.00', '240000.00']);
    // An asset category carries no debt, so its headline has no gap. The columns
    // are now read off the accounts' signs instead of assumed, which lands on the
    // same three numbers here.
    expect(res.netWorth).toEqual({ gross: '240000.00', liabilities: '0.00', net: '240000.00' });
    expect(res.accounts.map((a) => a.id)).toEqual(['a1']);
  });

  it('returns a null change when there is no history yet', async () => {
    const res = await (await makeService([])).build('user-1', overWindow('1y'), null);
    expect(res.change).toBeNull();
    expect(res.changeGross).toBeNull();
  });

  // The debt category is the one where "a category holds no debt of its own" stops
  // being true. Its total landing in the gross field makes the gross column read
  // negative while liabilities reads zero. The dashboard's own selector does not
  // offer this category, but the API takes any string, so the columns have to hold
  // up on their own.
  it('puts the debt category in the liabilities column, not in a negative gross', async () => {
    const res = await (await makeService(history())).build('user-1', overWindow('all'), ['passif']);
    expect(res.netWorth).toEqual({
      gross: '0.00',
      liabilities: '123323.87',
      net: '-123323.87',
    });
    expect(res.accounts.map((a) => a.id)).toEqual(['a3']);
  });

  // The reachable half of the same shape: an overdrawn current account is a debt
  // sitting inside an asset category the selector does offer. Reporting the signed sum
  // as the category's gross disagrees with the whole-portfolio gross computed from the
  // very same two accounts.
  it('counts an overdraft as a liability of its category, matching the whole portfolio', async () => {
    const valuation = {
      computeForUser: vi.fn().mockResolvedValue({
        netWorth: { gross: '20500.00', liabilities: '500.00', net: '20000.00' },
        allocation: [],
        accounts: [
          {
            id: 'c1',
            type: 'checking',
            assetClass: 'cash',
            valueEur: '20500.00',
            priceAsOf: null,
            pricedHoldings: 0,
            unpricedHoldings: 0,
          },
          {
            id: 'c2',
            type: 'checking',
            assetClass: 'cash',
            valueEur: '-500.00',
            priceAsOf: null,
            pricedHoldings: 0,
            unpricedHoldings: 0,
          },
        ],
        pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
      }),
    };
    const { db } = await emptyDatabase();
    const svc = new DashboardService(valuation as never, db, composition() as never);

    const res = await svc.build('user-1', overWindow('all'), ['courant']);
    expect(res.netWorth).toEqual({
      gross: '20500.00',
      liabilities: '500.00',
      net: '20000.00',
    });
    // The same three numbers the whole-portfolio valuation reports for these two.
    const whole = await svc.build('user-1', overWindow('all'), null);
    expect(res.netWorth).toEqual(whole.netWorth);
  });

  it('reads zero for a category absent from a stored point', async () => {
    const res = await (await makeService(history())).build('user-1', overWindow('all'), ['crypto']);
    // Two decimals because the figure is now summed rather than copied out of the
    // stored map: a set of one is still a set. The reader is unaffected: the chart
    // reads it as a number and the pill's own `startValue` still prints `0`, and the
    // stored values are themselves written to two decimals, so no other point moves.
    expect(res.series.map((s) => s.net)).toEqual(['0.00', '0.00', '0.00']);
    expect(res.netWorth).toEqual({ gross: '0.00', liabilities: '0.00', net: '0.00' });
    expect(res.change).toMatchObject({ startValue: '0', endValue: '0', abs: '0', pct: 0 });
  });
});

/**
 * One reader's book, and what a variation blind to the flows makes of it. The invested
 * bucket is worth 72 410,25 on 1 January and 90 183,40 on 6 August, with 4 220,50 paid
 * into it on 5 February and 3 979,62 on 20 May. Counted as a plain difference the card
 * reads +17 773,15 and +25 %, which is the reader's own two transfers presented as a
 * performance.
 */
describe("DashboardService: the variation does not count the reader's own deposits", () => {
  const ytd = () => [
    snap('2026-01-01', 118342.6, 0, { investissement: '72410.25', courant: '42018.36' }),
    snap('2026-05-20', 128000.0, 0, { investissement: '80000.00', courant: '44000.00' }),
    snap('2026-08-06', 142006.85, 0, { investissement: '90183.40', courant: '45932.35' }),
  ];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-06T12:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  it("takes the period's buys out of the gain shown on equities", async () => {
    const svc = await makeService(ytd(), [
      buy('2026-02-05', '4220.50'),
      buy('2026-05-20', '3979.62'),
    ]);
    const res = await svc.build('user-1', overWindow('ytd'), ['investissement']);

    expect(res.change!.contributions).toBe('8200.12');
    // 90 183,40 - 72 410,25 - 8 200,12, and not the 17 773,15 that was on screen.
    expect(res.change!.abs).toBe('9573.03');
    // Modified Dietz over the capital really at work: 72 410,25 + 4 220,50 x 182/217
    // + 3 979,62 x 78/217 = 77 380,49. Not the 24,5 % an unweighted denominator gives.
    expect(res.change!.pct).toBeCloseTo(12.3714, 4);
    // The gross curve of a category is the same number, so it gets the same answer.
    expect(res.changeGross!.abs).toBe('9573.03');
  });

  it("reads the lots of the requested category's accounts alone", async () => {
    const { svc, db } = await world(ytd(), []);
    // A PEA the valuation does not state, with a quoted line bought this year: a type
    // list would file it under the category, the headline was not summed from it.
    await db.seed('Account', [{ id: 'a5', userId: USER, name: 'PEA', type: 'pea' }]);
    await db.seed('Holding', [{ accountId: 'a5', assetId: 'etf', quantity: '1' }]);
    await db.seed('Trade', [
      {
        userId: USER,
        accountId: 'a5',
        assetId: 'etf',
        date: new Date('2026-02-05'),
        side: 'buy',
        quantity: '1',
        unitPrice: '4220.50',
        amount: '4220.50',
      },
    ]);
    const res = await svc.build('user-1', overWindow('ytd'), ['investissement']);
    // The accounts themselves, which are the ones the headline was summed from, and not
    // a list of types derived a second time from the category names. A type list answers
    // "which category" through `ACCOUNT_CATEGORY`, the coarse of the two groupings, and a
    // second derivation of a membership rule is a second place for it to be wrong.
    expect(res.change!.contributions).toBe('0');
    const [read] = lotReads(db);
    expect(read).toContain('"Trade"."userId" = $1');
    expect(read).toContain('"Trade"."accountId" IN ($2)');
  });

  // A whole net worth is not asked for its lots at all: the cash a buy takes out of a
  // current account the same reader is tracking is already in the figure, so counting
  // the buy again would subtract the same transfer twice. The household savings that
  // did come in from outside carry no date anywhere in this product; the performance
  // page is where that split is named.
  it('subtracts nothing from the whole portfolio, where a buy is an internal transfer', async () => {
    const { svc, db } = await world(ytd(), [buy('2026-02-05', '4220.50')]);
    const res = await svc.build('user-1', overWindow('ytd'), null);

    expect(res.change!.contributions).toBe('0');
    expect(res.change!.abs).toBe('23664.25');
    expect(lotReads(db)).toEqual([]);
  });

  // With no flow at all, Dietz is the plain variation: a category nothing was paid into
  // reads exactly what it read before.
  it('leaves a category with no movement exactly where it was', async () => {
    const res = await (
      await makeService(ytd(), [])
    ).build('user-1', overWindow('ytd'), ['investissement']);
    expect(res.change!.contributions).toBe('0');
    expect(res.change!.abs).toBe('17773.15');
    expect(res.change!.pct).toBeCloseTo(24.5451, 4);
  });

  // The curve values an unquoted line at nothing, so the money paid into it is no loss.
  it('subtracts no buy of a line the curve does not contain', async () => {
    const res = await (
      await makeService(ytd(), [buy('2026-02-05', '5000.00', 'unquoted')])
    ).build('user-1', overWindow('ytd'), ['investissement']);
    expect(res.change!.contributions).toBe('0');
    expect(res.change!.abs).toBe('17773.15');
  });

  // The account's own variation subtracts a transfer into its cash pocket; the pill must too.
  it('takes a transfer into the cash pocket out of the gain, as the account does', async () => {
    const cash = (date: string, balance: string, changeKind: string | null) => ({
      accountId: 'a4',
      date: new Date(`${date}T00:00:00.000Z`),
      balance: new Decimal(balance),
      changeKind,
    });
    const transfer = [
      cash('2025-12-01', '1000.00', null),
      cash('2026-03-02', '6000.00', 'transfer'),
    ];
    const res = await (
      await makeService(ytd(), [], transfer)
    ).build('user-1', overWindow('ytd'), ['investissement']);
    expect(res.change!.contributions).toBe('5000');
    expect(res.change!.abs).toBe('12773.15');
    expect(res.flowsKnown).toBe(true);

    // A step nobody qualified is money of unknown origin: the pill says so.
    const unsaid = [cash('2025-12-01', '1000.00', null), cash('2026-03-02', '6000.00', null)];
    const blind = await (
      await makeService(ytd(), [], unsaid)
    ).build('user-1', overWindow('ytd'), ['investissement']);
    expect(blind.flowsKnown).toBe(false);
  });

  // A sale is money out, so the market made more than the value shows, not less.
  it('counts a sale with the opposite sign', async () => {
    const res = await (
      await makeService(ytd(), [sell('2026-05-20', '3000.00')])
    ).build('user-1', overWindow('ytd'), ['investissement']);
    expect(res.change!.contributions).toBe('-3000');
    expect(res.change!.abs).toBe('20773.15');
  });
});

/**
 * The second reading of the same curve: each drawn point taken apart into the asset
 * categories it is made of, so the front can stack them to the figure above.
 */
describe('DashboardService.build: the breakdown by category', () => {
  it('gives each drawn point what it is made of, and the sum is the gross', async () => {
    const res = await (await makeService(history())).build('user-1', overWindow('all'), null);

    expect(res.stackCategories).toEqual(['courant', 'immobilier']);
    for (const point of res.series) {
      const bands = Object.values(point.byCat!).reduce((acc, v) => acc + Number(v), 0);
      expect(bands.toFixed(2)).toBe(Number(point.gross).toFixed(2));
    }
  });

  // The gap between the top of the stack and the net line is the debts, and it is the
  // one place a liability shows up on a chart of what is owned.
  it('leaves the debts out of the bands, as the gap between the stack and the line', async () => {
    const res = await (await makeService(history())).build('user-1', overWindow('all'), null);
    const last = res.series[res.series.length - 1]!;

    expect(Object.keys(last.byCat!)).not.toContain('passif');
    const bands = Object.values(last.byCat!).reduce((acc, v) => acc + Number(v), 0);
    expect((bands - Number(last.net)).toFixed(2)).toBe('123323.87');
  });

  // A curve already filtered to one category has nothing to be taken apart into, and
  // the header reads this null as "do not offer the control at all".
  it('offers no breakdown of a curve already filtered to one category', async () => {
    const res = await (
      await makeService(history())
    ).build('user-1', overWindow('all'), ['immobilier']);

    expect(res.stackCategories).toBeNull();
    expect(res.series.every((s) => s.byCat === undefined)).toBe(true);
  });

  // Payload, not correctness: the whole history is thousands of points and only the
  // drawn ones are ever stacked.
  it('carries the breakdown only on the points of the displayed window', async () => {
    const res = await (await makeService(history())).build('user-1', overWindow('3m'), null);

    expect(res.series.length).toBeLessThan(history().length);
    expect(res.series.every((s) => s.byCat !== undefined)).toBe(true);
  });

  /**
   * A period given as two days, which a shortcut cannot express: it has an upper end,
   * and that end is what the figures beside the curve are measured to.
   *
   * Measuring to the last stored point instead would describe a month the reader did not
   * ask about, under a heading naming the one they did.
   */
  it('cuts the curve at both ends of a period given as two days', async () => {
    const res = await (
      await makeService(history())
    ).build(
      'user-1',
      {
        window: null,
        start: new Date('2026-03-01T00:00:00.000Z'),
        end: new Date('2026-06-30T23:59:59.999Z'),
      },
      null,
    );

    expect(res.series.map((s) => s.date)).toEqual(['2026-06-30']);
    // The shortcut is null rather than invented, because no shortcut was asked for.
    expect(res.window).toBeNull();
    // From the last point at or before 1 March, which is the best reading of what the
    // wealth was on that day, to the end of the period and not to 29 July.
    expect(res.change).toMatchObject({ startValue: '124000', endValue: '134400' });
  });
});

/**
 * The filter with more than one box ticked. What has to be true of it is not the
 * drawing, the stack was already there, but the arithmetic under it: the curve is
 * the sum of what was ticked, the pill describes that curve and not the wealth around
 * it, and the bands add back up to the figure on top.
 */
describe('DashboardService.build: several categories at once', () => {
  it('draws the sum of the ticked categories, and nothing else', async () => {
    const svc = await makeService(history());
    const pair = await svc.build('user-1', overWindow('all'), ['courant', 'immobilier']);
    const courant = await svc.build('user-1', overWindow('all'), ['courant']);
    const immobilier = await svc.build('user-1', overWindow('all'), ['immobilier']);

    // Point by point, the sum of the two curves drawn on their own.
    expect(pair.series.map((s) => s.net)).toEqual(
      courant.series.map((s, i) => (Number(s.net) + Number(immobilier.series[i]!.net)).toFixed(2)),
    );
    // And on this book those two categories are every asset there is, so the pair is
    // the whole gross curve: a filter that adds up to everything draws everything.
    expect(pair.series.map((s) => s.gross)).toEqual(['252000.00', '258800.00', '260500.00']);
  });

  it('cuts the subset into its categories, and the bands rebuild the gross', async () => {
    const res = await (
      await makeService(history())
    ).build('user-1', overWindow('all'), ['courant', 'immobilier']);

    expect(res.stackCategories).toEqual(['courant', 'immobilier']);
    for (const point of res.series) {
      const bands = Object.values(point.byCat!).reduce((acc, v) => acc + Number(v), 0);
      expect(bands.toFixed(2)).toBe(Number(point.gross).toFixed(2));
    }
  });

  // A category with nothing under it is a band nobody can see, so it is not offered
  // even when the reader ticked it, and with one band left there is nothing to take
  // apart, which is the null the header reads as "do not offer the control".
  it('offers no breakdown when only one ticked category carries anything', async () => {
    const res = await (
      await makeService(history())
    ).build('user-1', overWindow('all'), ['courant', 'crypto']);

    expect(res.stackCategories).toBeNull();
    expect(res.series.every((s) => s.byCat === undefined)).toBe(true);
    // The curve is still the sum: crypto is worth zero here, not missing.
    expect(res.series.map((s) => s.net)).toEqual(['18000.00', '20000.00', '20500.00']);
  });

  it('bounds the pill, the heading and the accounts to the subset', async () => {
    const res = await (
      await makeService(history())
    ).build('user-1', overWindow('all'), ['courant', 'immobilier']);

    // The pill is measured on the curve that is drawn, both ends of it.
    expect(res.change).toMatchObject({ startValue: '252000', endValue: '260500' });
    expect(res.change!.pct).toBeCloseTo(3.373, 3);
    expect(res.netWorth).toEqual({
      gross: '260500.00',
      liabilities: '0.00',
      net: '260500.00',
    });
    expect(res.accounts.map((a) => a.id)).toEqual(['a1', 'a2']);
  });

  // The one place gross and net say different things about a set, and the reason the
  // two are summed apart: a debt is the gap between them, never a smaller asset.
  it('splits gross from net when a debt is in the set', async () => {
    const withDebt = [
      snap('2026-07-29', 260500, 123323.87, {
        immobilier: '240000.00',
        courant: '20500.00',
        passif: '-123323.87',
      }),
    ];
    const res = await (
      await makeService(withDebt)
    ).build('user-1', overWindow('all'), ['courant', 'passif']);

    expect(res.series[0]!.gross).toBe('20500.00');
    expect(res.series[0]!.net).toBe('-102823.87');
    // And the headline read off the accounts agrees with the curve's own two ends.
    expect(res.netWorth).toEqual({
      gross: '20500.00',
      liabilities: '123323.87',
      net: '-102823.87',
    });
  });
});

/**
 * The pot, and what may be subtracted from its variation. `categoryRecordsDatedFlows`
 * refuses to mix dated flows with typed balances inside one category; a set of
 * categories is one pot for the same reason, and this is that rule applied to it.
 */
describe('DashboardService: a mixed set subtracts no deposit', () => {
  const mixed = () => [
    snap('2026-01-01', 100000, 0, { livret: '30000.00', crypto: '10000.00' }),
    snap('2026-08-06', 130000, 0, { livret: '35000.00', crypto: '20000.00' }),
  ];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-06T12:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  // Livrets with Crypto is the pair the reader asked for. Subtracting the coins bought
  // and none of the savings paid in would leave a figure labelled "hors vos versements"
  // that only half is.
  it('does not even ask for the lots when a passbook is in the set', async () => {
    const { svc, db } = await world(mixed(), [buy('2026-03-01', '4000.00')]);
    const res = await svc.build('user-1', overWindow('ytd'), ['crypto', 'livret']);

    expect(res.flowsKnown).toBe(false);
    expect(res.change!.contributions).toBe('0');
    // 55 000 - 40 000, the plain move of the value, versements included.
    expect(res.change!.abs).toBe('15000');
    expect(lotReads(db)).toEqual([]);
  });

  // Two categories that both date their movements are a pot the product can talk about,
  // and the lots of both are what it talks about it with.
  it('subtracts the deposits when every category of the set dates them', async () => {
    const { svc, db } = await world(mixed(), [buy('2026-03-01', '4000.00')]);
    const res = await svc.build('user-1', overWindow('ytd'), ['crypto', 'investissement']);

    expect(res.flowsKnown).toBe(true);
    expect(res.change!.contributions).toBe('4000');
    // Scoped to the accounts of the pot, which on this fixture is the one securities
    // account: the reader holds no wallet, so the crypto half of the pot contributes no
    // account and therefore no lot. That is the whole change of shape here, the query
    // names the accounts the headline was summed from instead of every type the two
    // category names cover, so a category the reader has nothing under adds nothing.
    const [read] = lotReads(db);
    expect(read).toContain('"Trade"."accountId" IN ($2)');
  });

  // The whole wealth is not a pot with an edge: its transfers are internal and already
  // netted out, which is why nothing is subtracted there either, and why the card
  // says nothing about it. See `contributions`.
  it('leaves the whole portfolio out of this question', async () => {
    const res = await (await makeService(mixed(), [])).build('user-1', overWindow('ytd'), null);
    expect(res.flowsKnown).toBe(false);
    expect(res.categories).toBeNull();
  });
});

/**
 * The second decomposition of the same drawn points: not the asset categories a whole
 * wealth stacks into, but the accounts filed under the categories on screen.
 *
 * It is off unless a screen asks, and the two halves of that are what this block holds
 * to: the walk it costs is never paid by a caller who did not ask, and the bands sit on
 * exactly the days the curve is drawn on when one did. A band under a point the curve
 * does not draw is a band the reader cannot see; a point without one, in a stack, is a
 * hole.
 */
describe('DashboardService.build, the composition by account', () => {
  const bands = [
    {
      key: 'acc-1',
      name: 'Livret A',
      institution: 'Banque du Toucan',
      accounts: 1,
      archived: false,
      staleFrom: null,
    },
    {
      key: 'acc-2',
      name: 'PEL',
      institution: 'Banque du Martinet',
      accounts: 1,
      archived: true,
      staleFrom: '2026-06-30',
    },
  ];

  /** The same service, with a composition service that answers and can be inspected. */
  async function withComposition(byDate: Record<string, Record<string, string>>) {
    const svc = await makeService(history());
    const answer = { bands, byDate };
    const spy = vi.fn().mockResolvedValue(answer);
    (svc as unknown as { performance: { compositionOf: Mock } }).performance.compositionOf = spy;
    return { svc, spy };
  }

  it('asks for nothing and serves nothing when no screen asks for it', async () => {
    const { svc, spy } = await withComposition({});

    const res = await svc.build('user-1', overWindow('all'), ['courant']);

    expect(res.stackAccounts).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    // And not a byte of it on the points: the wealth curve of the dashboard draws this
    // very payload and has no use for it.
    expect(res.series.every((s) => !('byAccount' in s))).toBe(true);
  });

  it('asks the composition about exactly the drawn days', async () => {
    const { svc, spy } = await withComposition({});

    await svc.build('user-1', overWindow('all'), ['courant'], true);

    // The three stored points of `history()`, in the order they are drawn in. Not the
    // valuer's own grid and not the whole history: a band belongs under a point.
    expect(spy).toHaveBeenCalledWith(
      'user-1',
      ['courant'],
      ['2026-02-28', '2026-06-30', '2026-07-29'],
    );
  });

  it('puts a band under every drawn point, and the bands in the answer', async () => {
    const { svc } = await withComposition({
      '2026-02-28': { 'acc-1': '18000.00' },
      '2026-06-30': { 'acc-1': '18500.00', 'acc-2': '1500.00' },
      '2026-07-29': { 'acc-1': '19000.00', 'acc-2': '1500.00' },
    });

    const res = await svc.build('user-1', overWindow('all'), ['courant'], true);

    expect(res.stackAccounts).toEqual(bands);
    expect(res.series.map((s) => s.byAccount)).toEqual([
      { 'acc-1': '18000.00' },
      { 'acc-1': '18500.00', 'acc-2': '1500.00' },
      { 'acc-1': '19000.00', 'acc-2': '1500.00' },
    ]);
  });

  it('gives an empty object, never a hole, to a point the composition does not name', async () => {
    // A stack reads a missing key as a zero and a missing row as nothing at all: the
    // second would leave the bands undefined on that date and recharts drawing from the
    // point before it. So a day the answer says nothing about is an empty day.
    const { svc } = await withComposition({ '2026-06-30': { 'acc-1': '18500.00' } });

    const res = await svc.build('user-1', overWindow('all'), ['courant'], true);

    expect(res.series.map((s) => s.byAccount)).toEqual([{}, { 'acc-1': '18500.00' }, {}]);
  });

  it('leaves the whole portfolio out of this breakdown', async () => {
    const { svc, spy } = await withComposition({});

    // Fourteen accounts across eight categories is not a composition anybody asked for,
    // and the wealth curve already comes apart by category without a walk.
    const res = await svc.build('user-1', overWindow('all'), null, true);

    expect(res.stackAccounts).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
});

/**
 * Whether the bands really add up to the curve they decompose, and the three thresholds
 * that decide when the answer is worth a sentence.
 *
 * The bands are a walk over balances and prices; the curve is a stored sum whose breakdown
 * stops at the category. So they can part company, and a stack that does not total the
 * figure drawn over it is the one thing this reading may not do in silence. What it also
 * may not do is cry wolf: a rounding of a few cents, or three weeks of a nine-year history
 * left resting on a superseded balance, is not a reason to distrust the drawing, and
 * neither is one point out of the two a 24h window draws.
 */
describe('DashboardService.build, when the bands do not land on the curve', () => {
  const DAY = 86_400_000;

  /** `n` drawn points of one category, every one of them worth 20 000. */
  function curve(n: number) {
    const end = Date.UTC(2026, 6, 29);
    return Array.from({ length: n }, (_, i) =>
      snap(new Date(end - (n - 1 - i) * DAY).toISOString().slice(0, 10), 20000, 0, {
        courant: '20000.00',
      }),
    );
  }

  /** One band under each of those points, worth whatever `valueAt` says on that day. */
  function bands(points: ReturnType<typeof curve>, valueAt: (i: number) => string) {
    const byDate: Record<string, Record<string, string>> = {};
    points.forEach((p, i) => {
      byDate[p.date.toISOString().slice(0, 10)] = { a: valueAt(i) };
    });
    return byDate;
  }

  async function withBands(byDate: Record<string, Record<string, string>>, snapshots = history()) {
    const svc = await makeService(snapshots);
    (svc as unknown as { performance: { compositionOf: Mock } }).performance.compositionOf = vi
      .fn()
      .mockResolvedValue({ bands: [], byDate });
    return svc;
  }

  /** The reading the category page makes: the curve of `courant`, decomposed. */
  const read = async (points: ReturnType<typeof curve>, valueAt: (i: number) => string) =>
    (await withBands(bands(points, valueAt), points)).build(
      'user-1',
      overWindow('all'),
      ['courant'],
      true,
    );

  it('stays silent when the bands land on the curve', async () => {
    const res = await read(curve(12), () => '20000.00');

    expect(res.stackMismatch).toBeNull();
  });

  it('stays silent on a few cents, which is a rounding and not a disagreement', async () => {
    const res = await read(curve(12), (i) => (i % 2 === 0 ? '19999.98' : '20000.03'));

    expect(res.stackMismatch).toBeNull();
  });

  /**
   * Both halves in one test, or the change reads as a raised threshold: a tenth is only a
   * proportion once there are ten points to take it of, and a window that has them still
   * speaks on the ratio it always did.
   */
  it('reads half of a two-point window as no ratio, and half of a twenty-point one as one', async () => {
    const short = curve(2);
    const long = curve(20);
    const firstHalfMissing = (n: number) => (i: number) => (i < n / 2 ? '0.00' : '20000.00');

    const onShort = await read(short, firstHalfMissing(2));
    const onLong = await read(long, firstHalfMissing(20));

    expect(onShort.stackMismatch).toBeNull();
    expect(onLong.stackMismatch).toEqual({ points: 10, of: 20, worstEur: '20000.00' });
  });

  /**
   * The cost, taken knowingly: those same days sit in the wider windows, which do have a
   * ratio to take and do speak.
   */
  it('stays silent on a short window even when every one of its points disagrees', async () => {
    const res = await read(curve(8), () => '0.00');

    expect(res.stackMismatch).toBeNull();
  });

  it('keeps the tenth on a window long enough to take one', async () => {
    const twoOfTwenty = await read(curve(20), (i) => (i < 2 ? '0.00' : '20000.00'));
    const threeOfTwenty = await read(curve(20), (i) => (i < 3 ? '0.00' : '20000.00'));

    expect(twoOfTwenty.stackMismatch).toBeNull();
    expect(threeOfTwenty.stackMismatch).toMatchObject({ points: 3, of: 20 });
  });

  it('says the gap and its reach when the decomposition does not cover the curve', async () => {
    // The measured shape of the seeded savings category: the accounts carry nothing over
    // the stretch the modelled curve rises on, so the bands are zero under a curve that
    // says the reader owned something.
    const res = await read(curve(20), (i) => (i < 13 ? '0.00' : '20000.00'));

    expect(res.stackMismatch).toEqual({ points: 13, of: 20, worstEur: '20000.00' });
  });

  it('says nothing at all when the composition was not asked for', async () => {
    const points = curve(20);
    const res = await (
      await withBands(
        bands(points, () => '0.00'),
        points,
      )
    ).build('user-1', overWindow('all'), ['courant']);

    expect(res.stackMismatch).toBeNull();
  });
});

/**
 * The reader who holds a share of paper real estate, and the two figures that share is in
 * the wrong one of.
 *
 * `ACCOUNT_CATEGORY` answers "which category" from the type alone, so it files such a
 * share with the walls; `accountCategoryOf` tells them apart, and that is what the wealth
 * screen's own list already uses. `GET /dashboard` consulted the first, `papier` is not
 * among its values, and the unknown category fell back to the whole wealth: on 7 September
 * 2026 the Pierre-papier screen drew a Performance card reading 234 000 to 247 000 EUR and
 * "+20 995,17 EUR de variation" for one SCPI worth a fiftieth of that.
 *
 * Two answers have to change together, and this is where they are told apart from each
 * other. Which accounts the category holds today is `accountCategoryOf`, here. What it was
 * worth on a past day cannot be read off the stored points at all, their `byCat` has no
 * `papier` key and their `immobilier` key is the walls plus that very share, so those
 * days are valued by the collaborator, whose own answer is what the curve serves.
 * `category-regrouping.live.test.ts` is the same pair against a real database, with real
 * balances behind the valued curve.
 */
describe('DashboardService.build: a share of paper real estate is not a wall', () => {
  const accounts = [
    {
      id: 'walls',
      type: 'real_estate',
      realEstateKind: 'locatif',
      assetClass: 'real_estate',
      valueEur: '220000.00',
      priceAsOf: null,
      pricedHoldings: 0,
      unpricedHoldings: 0,
    },
    {
      id: 'paper',
      type: 'real_estate',
      realEstateKind: 'scpi',
      assetClass: 'real_estate',
      valueEur: '7000.00',
      priceAsOf: null,
      pricedHoldings: 0,
      unpricedHoldings: 0,
    },
    {
      id: 'livret',
      type: 'savings',
      realEstateKind: null,
      assetClass: 'cash',
      valueEur: '12000.00',
      priceAsOf: null,
      pricedHoldings: 0,
      unpricedHoldings: 0,
    },
  ];

  /* Written the way this product writes a point: the shares are inside `immobilier`,
     because that is the grouping the history was recorded under and it is not rewritten. */
  const stored = () => [
    snap('2026-01-01', 239000, 0, { immobilier: '227000.00', livret: '12000.00' }),
  ];

  /** What the valuer answers for the days a regrouped filter is drawn on. */
  const valuedCurve = [{ date: '2026-01-01', gross: '7000.00', net: '7000.00', incomplete: false }];

  async function makeMixed(curve = valuedCurve) {
    const valuation = {
      computeForUser: vi.fn().mockResolvedValue({
        netWorth: { gross: '239000.00', liabilities: '0.00', net: '239000.00' },
        allocation: [],
        accounts,
        pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
      }),
    };
    const db = await emptyDatabase();
    await db.seed('User', [
      { id: USER, email: 'u@example.test', username: 'u', passwordHash: 'x' },
    ]);
    await seedPoints(db, stored());
    const performance = {
      compositionOf: vi.fn().mockResolvedValue(null),
      curveOfCategories: vi.fn().mockResolvedValue(curve),
      securedDebtOf: vi.fn().mockResolvedValue(null),
    };
    const service = new DashboardService(valuation as never, db.db, performance as never);
    return { service, performance };
  }

  it("serves the reader's category and not their whole portfolio", async () => {
    const { service } = await makeMixed();
    const papier = await service.build('user-1', overWindow('all'), ['papier']);
    const everything = await service.build('user-1', overWindow('all'), null);

    // The condition: the two answered the same thing, to the cent.
    expect(papier.netWorth.net).not.toBe(everything.netWorth.net);
    expect(papier.series.map((s) => s.net)).not.toEqual(everything.series.map((s) => s.net));

    expect(papier.accounts.map((a) => a.id)).toEqual(['paper']);
    expect(papier.netWorth).toEqual({ gross: '7000.00', liabilities: '0.00', net: '7000.00' });
  });

  it('values the days instead of reading them, where the stored points say otherwise', async () => {
    const { service, performance } = await makeMixed();
    const papier = await service.build('user-1', overWindow('all'), ['papier']);

    // Read off the stored breakdown this would be a flat zero: `byCat` has never carried
    // the key. The days are asked of the valuer, on exactly the days of the history, and
    // its answer is what the curve is.
    expect(performance.curveOfCategories).toHaveBeenCalledWith(
      'user-1',
      ['papier'],
      ['2026-01-01'],
    );
    expect(papier.series).toEqual(valuedCurve);
    // And no category decomposition is offered over it: the stored bands are not the
    // parts of this curve, so a stack of them would not add up to the figure above it.
    expect(papier.stackCategories).toBeNull();
  });

  it('takes the share out of the walls, whose curve is valued too', async () => {
    const walls = [{ date: '2026-01-01', gross: '220000.00', net: '220000.00', incomplete: false }];
    const { service, performance } = await makeMixed(walls);
    const res = await service.build('user-1', overWindow('all'), ['immobilier']);

    expect(res.accounts.map((a) => a.id)).toEqual(['walls']);
    expect(res.netWorth.net).toBe('220000.00');
    // The stored point says 227 000 for this word, which is the walls plus the share the
    // reader clicked away from the walls to look at. Carving the share out changes what
    // both words denote, so both are valued.
    expect(performance.curveOfCategories).toHaveBeenCalled();
    expect(res.series).toEqual(walls);
  });

  it('leaves every other category on the stored points, valuing nothing', async () => {
    const { service, performance } = await makeMixed();
    const livret = await service.build('user-1', overWindow('all'), ['livret']);

    // The share is in neither of the words asked for, so the stored breakdown answers
    // exactly as it always has. Valuing it again would be a second arithmetic for one
    // curve, which is what this application refuses everywhere else.
    expect(performance.curveOfCategories).not.toHaveBeenCalled();
    expect(livret.series.map((s) => s.net)).toEqual(['12000.00']);
    expect(livret.netWorth.net).toBe('12000.00');
  });

  it('leaves the whole portfolio read off its points, shares counted with the walls', async () => {
    const { service, performance } = await makeMixed();
    const everything = await service.build('user-1', overWindow('all'), null);

    expect(performance.curveOfCategories).not.toHaveBeenCalled();
    expect(everything.series[0]!.net).toBe('239000');
    // The net-worth stack keeps counting the shares with the walls, which is what
    // `accountCategoryOf` asks for: a band re-split inside the history would appear on
    // the day of a deployment rather than on the day of a purchase.
    expect(everything.series[0]!.byCat).toEqual({
      immobilier: '227000.00',
      livret: '12000.00',
    });
  });
});

describe('DashboardService.build: the real estate net of its loans', () => {
  async function withSecured(owed: number[] | null, snapshots = history()) {
    const svc = await makeService(snapshots);
    const spy = vi.fn().mockResolvedValue(owed && owed.map((v) => new Decimal(v)));
    (svc as unknown as { performance: { securedDebtOf: Mock } }).performance.securedDebtOf = spy;
    return { svc, spy };
  }

  it('carries the linked loan on each point, so the stack top is the net', async () => {
    const { svc } = await withSecured([128000, 124400, 123323.87]);

    const res = await svc.build('user-1', overWindow('all'), null);

    expect(res.series.map((s) => s.secured)).toEqual(['128000.00', '124400.00', '123323.87']);
    const last = res.series[res.series.length - 1]!;
    const bands = Object.values(last.byCat!).reduce((acc, v) => acc + Number(v), 0);
    expect((bands - Number(last.secured)).toFixed(2)).toBe(Number(last.net).toFixed(2));
  });

  it('leaves an unlinked loan as the gap under the stack', async () => {
    // 100 000 of the 128 000 owed finances the house; the rest is linked to nothing.
    const { svc } = await withSecured([100000, 100000, 100000]);

    const res = await svc.build('user-1', overWindow('all'), null);

    expect(res.series[0]!.secured).toBe('100000.00');
  });

  it('marks nothing when no property carries a loan', async () => {
    const { svc } = await withSecured(null);

    const res = await svc.build('user-1', overWindow('all'), null);

    expect(res.series.every((s) => !('secured' in s))).toBe(true);
  });

  it('stops the band at zero when a loan outweighs the property', async () => {
    // A 40 000 studio under a 150 000 loan: the band can give up 40 000 and no more.
    const { svc } = await withSecured(
      [150000],
      [snap('2026-07-29', 60000, 150000, { immobilier: '40000.00', courant: '20000.00' })],
    );

    const res = await svc.build('user-1', overWindow('all'), null);

    expect(res.series[0]!.secured).toBe('40000.00');
  });

  it('asks nothing when the filter leaves the debts out', async () => {
    const { svc, spy } = await withSecured([128000, 124400, 123323.87]);

    await svc.build('user-1', overWindow('all'), ['immobilier', 'courant']);

    expect(spy).not.toHaveBeenCalled();
  });
});
