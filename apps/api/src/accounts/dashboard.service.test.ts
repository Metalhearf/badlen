import { describe, it, expect, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { DashboardService } from './dashboard.service';

/**
 * Faux dependencies: the service reads netWorthSnapshot.findMany and the current
 * valuation, nothing else. Values are the `mortgage` shape of the comprehension
 * review: a 240 000 home, a 123 323,87 loan and a current account, so gross and
 * net are two clearly different numbers.
 */
function makeService(snapshots: unknown[]) {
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
  };
  return new DashboardService(valuation as never, prisma as never);
}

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
  // Regression, defect A: the net value was copied into the gross field of every
  // point, so switching the header to "gross" changed the headline to a number the
  // curve underneath never reached, and the curve did not move a pixel.
  it('serves the stored gross column, not a second copy of the net one', async () => {
    const res = await makeService(history()).build('user-1', 'all', null);

    expect(res.series.map((s) => s.net)).toEqual(['124000', '134400', '137176.13']);
    expect(res.series.map((s) => s.gross)).toEqual(['252000', '258800', '260500']);
    // The headline for each mode is the end of the matching curve.
    expect(res.series[res.series.length - 1]!.gross).toBe(res.netWorth.gross.replace('.00', ''));
  });

  // Same defect, its other half: the change pill was computed on the net series
  // whatever the header was showing.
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
  // being true. Its total used to land in the gross field, so the gross column read
  // negative while liabilities read zero. The dashboard's own selector does not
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

  // The reachable half of the same defect: an overdrawn current account is a debt
  // sitting inside an asset category the selector does offer. The category used to
  // report the signed sum as its gross, which disagreed with the whole-portfolio
  // gross computed from the very same two accounts.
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
    const prisma = { netWorthSnapshot: { findMany: vi.fn().mockResolvedValue([]) } };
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
