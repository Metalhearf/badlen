import { describe, it, expect, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { ValuationService } from './valuation.service';
import { fakePriceHistory } from '../common/fake-prices';

/**
 * Minimal fake PrismaService: we only implement the reads the service touches
 * (account.findMany, the dated lots that decide what each line is held in, and the two
 * price statements answered by fakePriceHistory, which aggregates and filters for real).
 * Amounts are Decimal like what Prisma returns, so .toString() works.
 *
 * `lots` defaults to none, which is the state of every fixture below: no lot means the
 * stated quantity of each line stands, which is what these cases are about.
 */
function makeService(fixtures: { accounts: unknown[]; prices: unknown[]; lots?: unknown[] }) {
  const prices = fakePriceHistory(fixtures.prices);
  const prisma = {
    account: { findMany: vi.fn().mockResolvedValue(fixtures.accounts) },
    trade: { findMany: vi.fn().mockResolvedValue(fixtures.lots ?? []) },
    priceHistory: { groupBy: vi.fn(prices.groupBy), findMany: vi.fn(prices.findMany) },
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
        institution: 'Banque du Toucan',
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
        institution: 'Parquet Direct',
        costBasis: null,
        archivedAt: null,
        createdAt: new Date('2021-01-01'),
        holdings: [
          {
            assetId: 'asset-etf',
            quantity: new Decimal('10'),
            costBasis: new Decimal('1000'),
            asset: { kind: 'etf', currency: 'EUR' },
          },
        ],
        manualBalances: [],
      },
      {
        id: 'acc-crowd',
        name: 'Brique par Brique',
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
    // Lent at interest, so the class is `bonds`; the category stays `crowdlending`.
    expect(crowd.assetClass).toBe('bonds');
    expect(crowd.gainAbs).toBe('362.00');
    expect(crowd.gainPct).toBeCloseTo((362 / 3000) * 100, 6);
    expect(crowd.costBasis).toBe('3000.00');
  });

  it('retient le prix le plus recent par actif', async () => {
    const { svc, prisma } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    // If the older line (140) won, we would get 1400.
    const pea = res.accounts.find((a) => a.id === 'acc-pea')!;
    expect(pea.valueEur).toBe('1500.00');
    // The newest date per asset is asked of the database, not filtered out of the
    // whole series after reading it.
    expect(prisma.priceHistory.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ by: ['assetId'], _max: { date: true } }),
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
    // cash (24979.12) > bonds (3362, the crowdlending account) > equities (1500).
    expect(res.allocation.map((a) => a.assetClass)).toEqual(['cash', 'bonds', 'equities']);
    const byClass = Object.fromEntries(res.allocation.map((a) => [a.assetClass, a.valueEur]));
    expect(byClass.cash).toBe('24979.12');
    expect(byClass.bonds).toBe('3362.00');
    expect(byClass.equities).toBe('1500.00');
    const totalPct = res.allocation.reduce((s, a) => s + a.pct, 0);
    expect(totalPct).toBeCloseTo(100, 6);
  });

  /**
   * The net worth adds the account amounts this payload states, so a reader who checks
   * the header of /patrimoine against the category cards under it finds the same figure.
   *
   * It used to add the holdings behind those amounts and round once at the end, which is
   * the more accurate of the two and was a cent away from the six cards on the
   * demonstration account (396 850,34 against 396 850,35). Two accuracies of the same
   * money on one screen is not accuracy. The fixture below is that shape in miniature:
   * three lines each worth a third of a cent more than the cent they are stated at.
   */
  it('somme les montants des comptes, ceux que la reponse affiche', async () => {
    const holdings = ['a1', 'a2', 'a3'].map((assetId) => ({
      assetId,
      quantity: new Decimal('1'),
      costBasis: null,
      asset: { kind: 'etf', currency: 'EUR' },
    }));
    const { svc } = makeService({
      accounts: [
        {
          id: 'acc-a',
          name: 'CTO A',
          type: 'cto',
          institution: null,
          costBasis: null,
          archivedAt: null,
          createdAt: new Date('2020-01-01'),
          holdings: [holdings[0]!],
          manualBalances: [],
        },
        {
          id: 'acc-b',
          name: 'CTO B',
          type: 'cto',
          institution: null,
          costBasis: null,
          archivedAt: null,
          createdAt: new Date('2020-01-01'),
          holdings: [holdings[1]!],
          manualBalances: [],
        },
        {
          id: 'acc-c',
          name: 'CTO C',
          type: 'cto',
          institution: null,
          costBasis: null,
          archivedAt: null,
          createdAt: new Date('2020-01-01'),
          holdings: [holdings[2]!],
          manualBalances: [],
        },
      ],
      prices: ['a1', 'a2', 'a3'].map((assetId) => ({
        assetId,
        price: new Decimal('10.004'),
        date: new Date('2026-07-20'),
      })),
    });

    const res = await svc.computeForUser('u1');

    // Each account states 10,00 -- 10,004 rounded, which is what the card draws.
    expect(res.accounts.map((a) => a.valueEur)).toEqual(['10.00', '10.00', '10.00']);
    // So the header says thirty, and not the 30,012 -> 30,01 the exact walk answers.
    expect(res.netWorth.gross).toBe('30.00');
    expect(res.netWorth.net).toBe('30.00');
    const summed = res.accounts.reduce((t, a) => t.plus(new Decimal(a.valueEur)), new Decimal(0));
    expect(res.netWorth.gross).toBe(summed.toFixed(2));
  });

  it('renvoie zero partout sans compte', async () => {
    const { svc } = makeService({ accounts: [], prices: [] });
    const res = await svc.computeForUser('u1');
    expect(res.accounts).toHaveLength(0);
    expect(res.netWorth.net).toBe('0.00');
    expect(res.allocation).toHaveLength(0);
  });
});

describe('ValuationService: cas limites et devises', () => {
  const account = (over: Record<string, unknown>) => ({
    id: 'acc',
    name: 'Compte',
    type: 'cto',
    institution: null,
    costBasis: null,
    archivedAt: null,
    createdAt: new Date('2020-01-01'),
    holdings: [],
    manualBalances: [],
    ...over,
  });
  const holding = (over: Record<string, unknown> = {}) => ({
    assetId: 'asset-etf',
    quantity: new Decimal('10'),
    costBasis: null,
    asset: { kind: 'etf', currency: 'EUR' },
    ...over,
  });

  // No FX conversion anywhere in the app: only EUR prices are read, so a line
  // quoted in another currency is valued at zero rather than converted. That is a
  // decision, not an oversight: converting a history needs *historical* rates, so a
  // rate source, a cache and a fourth external dependency behind Yahoo, CoinGecko
  // and OpenFIGI. Until that is worth paying for, a zero the reader can see beats a
  // figure silently off by an exchange rate.
  it('ne lit que des prix en euros', async () => {
    const { svc, prisma } = makeService({
      accounts: [account({ holdings: [holding()] })],
      prices: [],
    });
    const res = await svc.computeForUser('u1');
    expect(prisma.priceHistory.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ currency: 'EUR' }) }),
    );
    // A holding without a EUR price weighs nothing, it does not throw.
    expect(res.accounts[0]!.valueEur).toBe('0.00');
    expect(res.netWorth.net).toBe('0.00');
  });

  it('laisse un compte a zero hors de l allocation', async () => {
    const { svc } = makeService({
      accounts: [
        account({ id: 'vide', manualBalances: [{ balance: new Decimal('0') }] }),
        account({
          id: 'plein',
          type: 'savings',
          manualBalances: [{ balance: new Decimal('100') }],
        }),
      ],
      prices: [],
    });
    const res = await svc.computeForUser('u1');
    expect(res.accounts.find((a) => a.id === 'vide')!.valueEur).toBe('0.00');
    expect(res.allocation.map((a) => a.assetClass)).toEqual(['cash']);
    expect(res.netWorth).toEqual({ gross: '100.00', liabilities: '0.00', net: '100.00' });
  });

  // An overdraft is not a loan: nothing flags it, and it must still be counted
  // as a debt rather than as a negative asset.
  it('compte un decouvert comme une dette et non comme un actif negatif', async () => {
    const { svc } = makeService({
      accounts: [
        account({
          id: 'maison',
          type: 'real_estate',
          manualBalances: [{ balance: new Decimal('240000') }],
        }),
        account({
          id: 'courant',
          type: 'checking',
          manualBalances: [{ balance: new Decimal('-1200') }],
        }),
      ],
      prices: [],
    });
    const res = await svc.computeForUser('u1');
    expect(res.accounts.find((a) => a.id === 'courant')!.valueEur).toBe('-1200.00');
    expect(res.netWorth).toEqual({
      gross: '240000.00',
      liabilities: '1200.00',
      net: '238800.00',
    });
    expect(res.allocation.map((a) => a.assetClass)).toEqual(['real_estate']);
  });

  it('additionne lignes et solde manuel sur un meme compte', async () => {
    const { svc } = makeService({
      accounts: [
        account({ holdings: [holding()], manualBalances: [{ balance: new Decimal('250.50') }] }),
      ],
      prices: [{ assetId: 'asset-etf', price: new Decimal('150'), date: new Date('2026-07-20') }],
    });
    const res = await svc.computeForUser('u1');
    // 10 x 150 + 250,50 de liquidites.
    expect(res.accounts[0]!.valueEur).toBe('1750.50');
  });

  it('arrondit la valeur d un compte au centime', async () => {
    const { svc } = makeService({
      accounts: [account({ holdings: [holding({ quantity: new Decimal('3') })] })],
      prices: [
        { assetId: 'asset-etf', price: new Decimal('33.333333'), date: new Date('2026-07-20') },
      ],
    });
    const res = await svc.computeForUser('u1');
    expect(res.accounts[0]!.valueEur).toBe('100.00');
  });

  it('ne calcule pas de pourcentage de plus-value sur un cout de revient nul', async () => {
    const { svc } = makeService({
      accounts: [
        account({
          holdings: [holding({ costBasis: new Decimal('0') })],
          manualBalances: [],
        }),
      ],
      prices: [{ assetId: 'asset-etf', price: new Decimal('150'), date: new Date('2026-07-20') }],
    });
    const res = await svc.computeForUser('u1');
    // The gain in euros is known, the ratio would divide by zero.
    expect(res.accounts[0]!.gainAbs).toBe('1500.00');
    expect(res.accounts[0]!.gainPct).toBeNull();
  });

  it('somme les couts de revient de plusieurs lignes', async () => {
    const { svc } = makeService({
      accounts: [
        account({
          holdings: [
            holding({ costBasis: new Decimal('1000.005') }),
            holding({ costBasis: new Decimal('1000.005') }),
          ],
        }),
      ],
      prices: [{ assetId: 'asset-etf', price: new Decimal('150'), date: new Date('2026-07-20') }],
    });
    const res = await svc.computeForUser('u1');
    // 3000 - 2000,01 : the cent survives the addition of two half-cents.
    expect(res.accounts[0]!.gainAbs).toBe('999.99');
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
        institution: 'Banque du Toucan',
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
        institution: 'Banque du Toucan',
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
