import { describe, it, expect, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { ValuationService } from './valuation.service';

/**
 * Faux PrismaService minimal: on n'implemente que les deux lectures que le
 * service touche (account.findMany, priceHistory.findMany). Les montants sont
 * des Decimal comme ce que renvoie Prisma, donc .toString() marche.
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
  // Trois comptes couvrant les trois chemins de valorisation:
  //  - livret: solde manuel, pas de cout de revient
  //  - PEA: ligne avec quantite x prix + cout de revient de la ligne
  //  - crowdlending: solde manuel + cout de revient au niveau du compte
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
    // Deux lignes pour le meme actif: la premiere (plus recente) doit gagner.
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
    // 10 x 150 = 1500, cout de revient 1000 -> +500 (+50%).
    expect(pea.valueEur).toBe('1500.00');
    expect(pea.assetClass).toBe('equities');
    expect(pea.gainAbs).toBe('500.00');
    expect(pea.gainPct).toBeCloseTo(50, 6);
    // costBasis au niveau du compte reste null (la ligne porte le sien).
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
    // Si la seconde ligne (140) l'emportait, on aurait 1400.
    const pea = res.accounts.find((a) => a.id === 'acc-pea')!;
    expect(pea.valueEur).toBe('1500.00');
    // On lit bien les prix tries par date desc.
    expect(prisma.priceHistory.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { date: 'desc' } }),
    );
  });

  it('agrege le net worth sur tous les comptes', async () => {
    const { svc } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    // 24979.12 + 1500 + 3362 = 29841.12, aucune dette.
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
