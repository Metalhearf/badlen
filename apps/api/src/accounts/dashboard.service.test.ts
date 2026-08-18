import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { Decimal } from 'decimal.js';
import { DashboardService } from './dashboard.service';

/**
 * Faux dependencies: the service reads netWorthSnapshot.findMany and the current
 * valuation, nothing else. Values are the `mortgage` shape of the comprehension
 * review: a 240 000 home, a 123 323,87 loan and a current account, so gross and
 * net are two clearly different numbers.
 */
function makeService(snapshots: unknown[], trades: unknown[] = []) {
  const valuation = {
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
      ],
      pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
    }),
  };
  const prisma = {
    netWorthSnapshot: { findMany: vi.fn().mockResolvedValue(snapshots) },
    trade: { findMany: vi.fn().mockResolvedValue(trades) },
  };
  return new DashboardService(valuation as never, prisma as never);
}

/** A dated lot as the service selects it: the day, the direction and the amount. */
const buy = (date: string, amount: string) => ({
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
    const res = await makeService(history()).build('user-1', 'all', null);

    expect(res.series.map((s) => s.net)).toEqual(['124000', '134400', '137176.13']);
    expect(res.series.map((s) => s.gross)).toEqual(['252000', '258800', '260500']);
    // The headline for each mode is the end of the matching curve.
    expect(res.series[res.series.length - 1]!.gross).toBe(res.netWorth.gross.replace('.00', ''));
  });

  // The other half of the same shape: a change pill computed on the net series whatever
  // the header is showing.
  it('computes one change per curve so the pill matches what is drawn', async () => {
    const res = await makeService(history()).build('user-1', 'all', null);

    expect(res.change).toMatchObject({ startValue: '124000', endValue: '137176.13' });
    expect(res.change!.pct).toBeCloseTo(10.63, 2);
    expect(res.changeGross).toMatchObject({ startValue: '252000', endValue: '260500' });
    expect(res.changeGross!.pct).toBeCloseTo(3.37, 2);
  });

  it('reads a selected category off the breakdown, where gross and net are one number', async () => {
    const res = await makeService(history()).build('user-1', 'all', 'immobilier');

    expect(res.series.map((s) => s.net)).toEqual(['234000.00', '238800.00', '240000.00']);
    expect(res.series.map((s) => s.gross)).toEqual(['234000.00', '238800.00', '240000.00']);
    // An asset category carries no debt, so its headline has no gap. The columns
    // are now read off the accounts' signs instead of assumed, which lands on the
    // same three numbers here.
    expect(res.netWorth).toEqual({ gross: '240000.00', liabilities: '0.00', net: '240000.00' });
    expect(res.accounts.map((a) => a.id)).toEqual(['a1']);
  });

  it('returns a null change when there is no history yet', async () => {
    const res = await makeService([]).build('user-1', '1y', null);
    expect(res.change).toBeNull();
    expect(res.changeGross).toBeNull();
  });

  // The debt category is the one where "a category holds no debt of its own" stops
  // being true. Its total landing in the gross field makes the gross column read
  // negative while liabilities reads zero. The dashboard's own selector does not
  // offer this category, but the API takes any string, so the columns have to hold
  // up on their own.
  it('puts the debt category in the liabilities column, not in a negative gross', async () => {
    const res = await makeService(history()).build('user-1', 'all', 'passif');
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
    const prisma = {
      netWorthSnapshot: { findMany: vi.fn().mockResolvedValue([]) },
      trade: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const svc = new DashboardService(valuation as never, prisma as never);

    const res = await svc.build('user-1', 'all', 'courant');
    expect(res.netWorth).toEqual({
      gross: '20500.00',
      liabilities: '500.00',
      net: '20000.00',
    });
    // The same three numbers the whole-portfolio valuation reports for these two.
    const whole = await svc.build('user-1', 'all', null);
    expect(res.netWorth).toEqual(whole.netWorth);
  });

  it('reads zero for a category absent from a stored point', async () => {
    const res = await makeService(history()).build('user-1', 'all', 'crypto');
    expect(res.series.map((s) => s.net)).toEqual(['0', '0', '0']);
    expect(res.netWorth).toEqual({ gross: '0.00', liabilities: '0.00', net: '0.00' });
    expect(res.change).toMatchObject({ startValue: '0', endValue: '0', abs: '0', pct: 0 });
  });
});

/**
 * A real book, and what a variation blind to the flows makes of it. The invested bucket
 * is worth 82 089,30 on 1 January and 105 168,85 on 6 August, with 5 008,64 paid into it
 * on 5 February and 5 001,48 on 20 May. Counted as a plain difference the card reads
 * +23 079,55 and +28 %, which is the reader's own two transfers presented as a
 * performance.
 */
describe('DashboardService: la variation ne compte pas les versements du lecteur', () => {
  const ytd = () => [
    snap('2026-01-01', 166754.95, 0, { investissement: '82089.30', courant: '45953.73' }),
    snap('2026-05-20', 180000.0, 0, { investissement: '95000.00', courant: '47000.00' }),
    snap('2026-08-06', 190960.47, 0, { investissement: '105168.85', courant: '49638.00' }),
  ];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-06T12:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('retire les achats de la periode du gain affiche sur les actions', async () => {
    const svc = makeService(ytd(), [buy('2026-02-05', '5008.64'), buy('2026-05-20', '5001.48')]);
    const res = await svc.build('user-1', 'ytd', 'investissement');

    expect(res.change!.contributions).toBe('10010.12');
    // 105 168,85 - 82 089,30 - 10 010,12, and not the 23 079,55 that was on screen.
    expect(res.change!.abs).toBe('13069.43');
    // Modified Dietz over the capital really at work: 82 089,30 + 5 008,64 x 182/217
    // + 5 001,48 x 78/217 = 88 087,86. Not the 28,1 % an unweighted denominator gives.
    expect(res.change!.pct).toBeCloseTo(14.8368, 4);
    // The gross curve of a category is the same number, so it gets the same answer.
    expect(res.changeGross!.abs).toBe('13069.43');
  });

  it('lit les lots des seuls comptes de la categorie demandee', async () => {
    const svc = makeService(ytd(), []);
    await svc.build('user-1', 'ytd', 'investissement');
    const where = (svc as unknown as { prisma: { trade: { findMany: Mock } } }).prisma.trade
      .findMany.mock.calls[0]![0].where;
    expect(where.userId).toBe('user-1');
    expect(where.account.type.in.sort()).toEqual(['av', 'cto', 'pea']);
  });

  // A whole net worth is not asked for its lots at all: the cash a buy takes out of a
  // current account the same reader is tracking is already in the figure, so counting
  // the buy again would subtract the same transfer twice. The household savings that
  // did come in from outside carry no date anywhere in this product; the performance
  // page is where that split is named.
  it('ne retranche rien du patrimoine entier, ou l achat est un virement interne', async () => {
    const svc = makeService(ytd(), [buy('2026-02-05', '5008.64')]);
    const res = await svc.build('user-1', 'ytd', null);

    expect(res.change!.contributions).toBe('0');
    expect(res.change!.abs).toBe('24205.52');
    expect(
      (svc as unknown as { prisma: { trade: { findMany: Mock } } }).prisma.trade.findMany,
    ).not.toHaveBeenCalled();
  });

  // With no flow at all, Dietz is the plain variation: a category nothing was paid into
  // reads exactly what it read before.
  it('laisse une categorie sans mouvement exactement ou elle etait', async () => {
    const res = await makeService(ytd(), []).build('user-1', 'ytd', 'investissement');
    expect(res.change!.contributions).toBe('0');
    expect(res.change!.abs).toBe('23079.55');
    expect(res.change!.pct).toBeCloseTo(28.1152, 4);
  });

  // A sale is money out, so the market made more than the value shows, not less.
  it('compte une vente avec le signe oppose', async () => {
    const res = await makeService(ytd(), [sell('2026-05-20', '3000.00')]).build(
      'user-1',
      'ytd',
      'investissement',
    );
    expect(res.change!.contributions).toBe('-3000');
    expect(res.change!.abs).toBe('26079.55');
  });
});

/**
 * The second reading of the same curve: each drawn point taken apart into the asset
 * categories it is made of, so the front can stack them to the figure above.
 */
describe('DashboardService.build: la decomposition par categorie', () => {
  it('donne a chaque point dessine ce dont il est fait, et la somme est le brut', async () => {
    const res = await makeService(history()).build('user-1', 'all', null);

    expect(res.stackCategories).toEqual(['courant', 'immobilier']);
    for (const point of res.series) {
      const bands = Object.values(point.byCat!).reduce((acc, v) => acc + Number(v), 0);
      expect(bands.toFixed(2)).toBe(Number(point.gross).toFixed(2));
    }
  });

  // The gap between the top of the stack and the net line is the debts, and it is the
  // one place a liability shows up on a chart of what is owned.
  it('laisse les dettes hors des bandes, comme l ecart entre la pile et la ligne', async () => {
    const res = await makeService(history()).build('user-1', 'all', null);
    const last = res.series[res.series.length - 1]!;

    expect(Object.keys(last.byCat!)).not.toContain('passif');
    const bands = Object.values(last.byCat!).reduce((acc, v) => acc + Number(v), 0);
    expect((bands - Number(last.net)).toFixed(2)).toBe('123323.87');
  });

  // A curve already filtered to one category has nothing to be taken apart into, and
  // the header reads this null as "do not offer the control at all".
  it('ne propose aucune decomposition d une courbe deja filtree sur une categorie', async () => {
    const res = await makeService(history()).build('user-1', 'all', 'immobilier');

    expect(res.stackCategories).toBeNull();
    expect(res.series.every((s) => s.byCat === undefined)).toBe(true);
  });

  // Payload, not correctness: the whole history is thousands of points and only the
  // drawn ones are ever stacked.
  it('ne porte la decomposition que sur les points de la fenetre affichee', async () => {
    const res = await makeService(history()).build('user-1', '3m', null);

    expect(res.series.length).toBeLessThan(history().length);
    expect(res.series.every((s) => s.byCat !== undefined)).toBe(true);
  });
});
