import { describe, it, expect, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { ValuationService } from './valuation.service';

/**
 * Minimal fake PrismaService: we only implement the two reads the service
 * touches (account.findMany, priceHistory.findMany). Amounts are Decimal like
 * what Prisma returns, so .toString() works.
 */
function makeService(fixtures: {
  accounts: unknown[];
  prices: unknown[];
}) {
  const prisma = {
    account: { findMany: vi.fn().mockResolvedValue(fixtures.accounts) },
    priceHistory: { findMany: vi.fn().mockResolvedValue(fixtures.prices) },
  };
  return { svc: new ValuationService(prisma as never), prisma };
}

describe('ValuationService.computeForUser', () => {
  // Three accounts covering the three valuation paths:
  //  - livret: manual balance, no cost basis
  //  - PEA: line with quantity x price + line cost basis
  //  - crowdlending: manual balance + account-level cost basis
  function fixtures() {
    const accounts = [
      {
        id: 'acc-livret',
        name: 'Livret A',
        type: 'savings',
        institution: 'BoursoBank',
        costBasis: null,
        archivedAt: null,
        createdAt: new Date('2020-01-01'),
        holdings: [],
        manualBalances: [{ balance: new Decimal('24979.12'), date: new Date('2026-07-01') }],
      },
      {
        id: 'acc-pea',
        name: 'PEA',
        type: 'pea',
        institution: 'Bourse Direct',
        costBasis: null,
        archivedAt: null,
        createdAt: new Date('2021-01-01'),
        holdings: [
          {
            assetId: 'asset-etf',
            quantity: new Decimal('10'),
            costBasis: new Decimal('1000'),
            asset: { kind: 'etf' },
          },
        ],
        manualBalances: [],
      },
      {
        id: 'acc-crowd',
        name: 'La Premiere Brique',
        type: 'crowdlending',
        institution: null,
        costBasis: new Decimal('3000'),
        archivedAt: null,
        createdAt: new Date('2022-01-01'),
        holdings: [],
        manualBalances: [{ balance: new Decimal('3362'), date: new Date('2026-07-01') }],
      },
    ];
    // Two lines for the same asset: the first (most recent) should win.
    const prices = [
      { assetId: 'asset-etf', price: new Decimal('150'), date: new Date('2026-07-20') },
      { assetId: 'asset-etf', price: new Decimal('140'), date: new Date('2026-07-19') },
    ];
    return { accounts, prices };
  }

  it('value un compte a solde manuel sans plus-value', async () => {
    const { svc } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    const livret = res.accounts.find((a) => a.id === 'acc-livret')!;
    expect(livret.valueEur).toBe('24979.12');
    expect(livret.assetClass).toBe('cash');
    expect(livret.gainAbs).toBeNull();
    expect(livret.gainPct).toBeNull();
    expect(livret.costBasis).toBeNull();
  });

  it('value un compte a lignes (quantite x dernier prix) avec plus-value de la ligne', async () => {
    const { svc } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    const pea = res.accounts.find((a) => a.id === 'acc-pea')!;
    // 10 x 150 = 1500, cost basis 1000 -> +500 (+50%).
    expect(pea.valueEur).toBe('1500.00');
    expect(pea.assetClass).toBe('equities');
    expect(pea.gainAbs).toBe('500.00');
    expect(pea.gainPct).toBeCloseTo(50, 6);
    // account-level costBasis stays null (the line carries its own).
    expect(pea.costBasis).toBeNull();
  });

  it('utilise le cout de revient au niveau du compte quand aucune ligne', async () => {
    const { svc } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    const crowd = res.accounts.find((a) => a.id === 'acc-crowd')!;
    // 3362 - 3000 = 362 (+12.07%).
    expect(crowd.valueEur).toBe('3362.00');
    expect(crowd.assetClass).toBe('real_estate');
    expect(crowd.gainAbs).toBe('362.00');
    expect(crowd.gainPct).toBeCloseTo((362 / 3000) * 100, 6);
    expect(crowd.costBasis).toBe('3000.00');
  });

  it('retient la premiere ligne de prix (la plus recente) par actif', async () => {
    const { svc, prisma } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    // If the second line (140) won, we would get 1400.
    const pea = res.accounts.find((a) => a.id === 'acc-pea')!;
    expect(pea.valueEur).toBe('1500.00');
    // We read prices sorted by date desc.
    expect(prisma.priceHistory.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { date: 'desc' } }),
    );
  });

  it('agrege le net worth sur tous les comptes', async () => {
    const { svc } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    // 24979.12 + 1500 + 3362 = 29841.12, no liabilities.
    expect(res.netWorth.gross).toBe('29841.12');
    expect(res.netWorth.liabilities).toBe('0.00');
    expect(res.netWorth.net).toBe('29841.12');
  });

  it('regroupe l allocation par classe d actif, triee par valeur', async () => {
    const { svc } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    // cash (24979.12) > real_estate (3362) > equities (1500).
    expect(res.allocation.map((a) => a.assetClass)).toEqual(['cash', 'real_estate', 'equities']);
    const byClass = Object.fromEntries(res.allocation.map((a) => [a.assetClass, a.valueEur]));
    expect(byClass.cash).toBe('24979.12');
    expect(byClass.real_estate).toBe('3362.00');
    expect(byClass.equities).toBe('1500.00');
    const totalPct = res.allocation.reduce((s, a) => s + a.pct, 0);
    expect(totalPct).toBeCloseTo(100, 6);
  });

  it('renvoie zero partout sans compte', async () => {
    const { svc } = makeService({ accounts: [], prices: [] });
    const res = await svc.computeForUser('u1');
    expect(res.accounts).toHaveLength(0);
    expect(res.netWorth.net).toBe('0.00');
    expect(res.allocation).toHaveLength(0);
  });
});

describe('ValuationService: immobilier et prets', () => {
  // A house (asset) and a mortgage (liability), both valued by a manual balance.
  function fixtures() {
    const accounts = [
      {
        id: 'acc-house',
        name: 'Residence principale',
        type: 'real_estate',
        institution: null,
        costBasis: null,
        archivedAt: null,
        createdAt: new Date('2019-01-01'),
        holdings: [],
        manualBalances: [{ balance: new Decimal('300000'), date: new Date('2026-07-01') }],
      },
      {
        id: 'acc-loan',
        name: 'Credit immobilier',
        type: 'loan',
        institution: 'BoursoBank',
        costBasis: null,
        archivedAt: null,
        createdAt: new Date('2019-01-01'),
        holdings: [],
        manualBalances: [{ balance: new Decimal('180000'), date: new Date('2026-07-01') }],
      },
      {
        id: 'acc-livret',
        name: 'Livret A',
        type: 'savings',
        institution: 'BoursoBank',
        costBasis: null,
        archivedAt: null,
        createdAt: new Date('2020-01-01'),
        holdings: [],
        manualBalances: [{ balance: new Decimal('20000'), date: new Date('2026-07-01') }],
      },
    ];
    return { accounts, prices: [] };
  }

  it('un bien immobilier alimente le brut et la classe immobilier', async () => {
    const { svc } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    const house = res.accounts.find((a) => a.id === 'acc-house')!;
    expect(house.valueEur).toBe('300000.00');
    expect(house.assetClass).toBe('real_estate');
    // Real estate + livret count towards gross; the loan does not.
    expect(res.netWorth.gross).toBe('320000.00');
    const realEstate = res.allocation.find((a) => a.assetClass === 'real_estate')!;
    expect(realEstate.valueEur).toBe('300000.00');
  });

  it('un pret reduit le net (net = brut - passif) sans gonfler le brut', async () => {
    const { svc } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    const loan = res.accounts.find((a) => a.id === 'acc-loan')!;
    // Loan shows as a negative contribution.
    expect(loan.valueEur).toBe('-180000.00');
    expect(res.netWorth.gross).toBe('320000.00');
    expect(res.netWorth.liabilities).toBe('180000.00');
    expect(res.netWorth.net).toBe('140000.00');
  });

  it('exclut le pret de l allocation qui somme toujours a 100%', async () => {
    const { svc } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    // Only asset classes appear (cash + real_estate); the loan is excluded.
    expect(res.allocation.map((a) => a.assetClass).sort()).toEqual(['cash', 'real_estate']);
    const totalPct = res.allocation.reduce((s, a) => s + a.pct, 0);
    expect(totalPct).toBeCloseTo(100, 6);
    const totalVal = res.allocation.reduce((s, a) => s + Number(a.valueEur), 0);
    expect(totalVal).toBeCloseTo(320000, 6);
  });
});
