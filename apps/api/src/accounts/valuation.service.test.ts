import { describe, it, expect } from 'vitest';
import { Decimal } from 'decimal.js';
import { ValuationService } from './valuation.service';
import { emptyDatabase } from '../common/test-db';

const USER = 'u1';

/** An account as the valuation reads it: its lines with their asset, and its balance. */
interface FixtureAccount {
  id: string;
  name: string;
  type: string;
  institution: string | null;
  costBasis: Decimal | null;
  archivedAt: Date | null;
  createdAt: Date;
  connectorMeta?: object;
  holdings: {
    assetId: string;
    quantity: Decimal;
    costBasis: Decimal | null;
    asset: { kind: string; currency: string };
  }[];
  manualBalances: { balance: Decimal; date?: Date }[];
}

interface FixturePrice {
  assetId: string;
  price: Decimal;
  date: Date;
  currency?: string;
}

interface FixtureLot {
  accountId: string;
  assetId: string;
  date: Date;
  side: string;
  quantity: Decimal;
  amount: Decimal;
}

const text = (v: Decimal | null) => (v === null ? null : v.toString());

/**
 * The fixtures below are accounts as the valuation reads them, written into the database:
 * the accounts, the assets their lines name, the lines, the balances (dated 1 July when the
 * case does not care), the prices and the dated lots.
 *
 * `lots` defaults to none, which is the state of every fixture below: no lot means the
 * stated quantity of each line stands, which is what these cases are about.
 */
async function makeService(fixtures: { accounts: unknown[]; prices: unknown[]; lots?: unknown[] }) {
  const accounts = fixtures.accounts as FixtureAccount[];
  const prices = fixtures.prices as FixturePrice[];
  const lots = (fixtures.lots ?? []) as FixtureLot[];
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: USER, email: 'u1@example.test', username: 'u1', passwordHash: 'x' }]);
  const assets = new Map<string, { kind: string; currency: string }>();
  for (const h of accounts.flatMap((a) => a.holdings)) {
    if (!assets.has(h.assetId)) assets.set(h.assetId, h.asset);
  }
  await seed(
    'Asset',
    [...assets].map(([id, a]) => ({ id, userId: USER, name: id, ...a })),
  );
  await seed(
    'Account',
    accounts.map((a) => ({
      id: a.id,
      userId: USER,
      name: a.name,
      type: a.type,
      institution: a.institution,
      costBasis: text(a.costBasis),
      archivedAt: a.archivedAt,
      createdAt: a.createdAt,
      connectorMeta: a.connectorMeta ?? null,
    })),
  );
  await seed(
    'Holding',
    accounts.flatMap((a) =>
      a.holdings.map((h) => ({
        accountId: a.id,
        assetId: h.assetId,
        quantity: text(h.quantity),
        costBasis: text(h.costBasis),
      })),
    ),
  );
  await seed(
    'ManualBalance',
    accounts.flatMap((a) =>
      a.manualBalances.map((b) => ({
        accountId: a.id,
        date: b.date ?? new Date('2026-07-01'),
        balance: text(b.balance),
      })),
    ),
  );
  await seed(
    'PriceHistory',
    prices.map((p) => ({
      assetId: p.assetId,
      date: p.date,
      price: text(p.price),
      currency: p.currency ?? 'EUR',
    })),
  );
  await seed(
    'Trade',
    lots.map((l) => ({
      ...l,
      userId: USER,
      quantity: text(l.quantity),
      unitPrice: text(l.amount.div(l.quantity)),
      amount: text(l.amount),
    })),
  );
  return { svc: new ValuationService(db) };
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

  it('values an account with a stated balance and no gain', async () => {
    const { svc } = await makeService(fixtures());
    const res = await svc.computeForUser('u1');
    const livret = res.accounts.find((a) => a.id === 'acc-livret')!;
    expect(livret.valueEur).toBe('24979.12');
    expect(livret.assetClass).toBe('cash');
    expect(livret.gainAbs).toBeNull();
    expect(livret.gainPct).toBeNull();
    expect(livret.costBasis).toBeNull();
  });

  it("values an account of lines (quantity times last price) with the line's gain", async () => {
    const { svc } = await makeService(fixtures());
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

  it('counts no gain on a value whose cost nobody stated', async () => {
    const base = fixtures();
    const etf = base.accounts.find((a) => a.id === 'acc-pea')!.holdings[0]!;
    const pea = {
      ...base.accounts.find((a) => a.id === 'acc-pea')!,
      holdings: [
        etf,
        {
          assetId: 'asset-fund',
          quantity: new Decimal('10'),
          costBasis: null,
          asset: { kind: 'fund', currency: 'EUR' },
        },
      ],
    };
    const av = {
      ...pea,
      id: 'acc-av',
      type: 'av',
      costBasis: new Decimal('60000') as never,
      holdings: [etf],
      // The fonds euros: inside the value, and no line's cost answers it.
      manualBalances: [{ balance: new Decimal('50000'), date: new Date('2026-07-01') }],
    };
    const prices = [
      ...base.prices,
      { assetId: 'asset-fund', price: new Decimal('50'), date: new Date('2026-07-20') },
    ];
    const { svc } = await makeService({ accounts: [pea, av], prices });
    const res = await svc.computeForUser('u1');

    const both = res.accounts.find((a) => a.id === 'acc-pea')!;
    expect(both.valueEur).toBe('2000.00');
    expect(both.gainAbs).toBe('500.00');
    expect(both.gainPct).toBeCloseTo(50, 6);
    const life = res.accounts.find((a) => a.id === 'acc-av')!;
    expect(life.valueEur).toBe('51500.00');
    expect(life.gainAbs).toBe('500.00');
  });

  it('uses the account-level cost basis when there is no line', async () => {
    const { svc } = await makeService(fixtures());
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

  it('keeps the newest price per asset', async () => {
    const { svc } = await makeService(fixtures());
    const res = await svc.computeForUser('u1');
    // If the older line (140) won, we would get 1400.
    const pea = res.accounts.find((a) => a.id === 'acc-pea')!;
    expect(pea.valueEur).toBe('1500.00');
  });

  it('aggregates the net worth over every account', async () => {
    const { svc } = await makeService(fixtures());
    const res = await svc.computeForUser('u1');
    // 24979.12 + 1500 + 3362 = 29841.12, no liabilities.
    expect(res.netWorth.gross).toBe('29841.12');
    expect(res.netWorth.liabilities).toBe('0.00');
    expect(res.netWorth.net).toBe('29841.12');
  });

  it('groups the allocation by asset class, sorted by value', async () => {
    const { svc } = await makeService(fixtures());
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
   * Adding the holdings behind those amounts and rounding once at the end is the more
   * accurate of the two and lands a cent away from the six cards (396 850,34 against
   * 396 850,35 on the demonstration account). Two accuracies of the same money on one
   * screen is not accuracy. The fixture below is that shape in miniature: three lines
   * each worth a third of a cent more than the cent they are stated at.
   */
  it('sums the account amounts, the ones the answer states', async () => {
    const holdings = ['a1', 'a2', 'a3'].map((assetId) => ({
      assetId,
      quantity: new Decimal('1'),
      costBasis: null,
      asset: { kind: 'etf', currency: 'EUR' },
    }));
    const { svc } = await makeService({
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

    // Each account states 10,00 (10,004 rounded), which is what the card draws.
    expect(res.accounts.map((a) => a.valueEur)).toEqual(['10.00', '10.00', '10.00']);
    // So the header says thirty, and not the 30,012 -> 30,01 the exact walk answers.
    expect(res.netWorth.gross).toBe('30.00');
    expect(res.netWorth.net).toBe('30.00');
    const summed = res.accounts.reduce((t, a) => t.plus(new Decimal(a.valueEur)), new Decimal(0));
    expect(res.netWorth.gross).toBe(summed.toFixed(2));
  });

  it("values a chain-read wallet at the chain's quantity, its lots giving only the average cost", async () => {
    const wallet = {
      id: 'acc-eth',
      name: 'Wallet',
      type: 'crypto_wallet',
      institution: null,
      costBasis: null,
      archivedAt: null,
      createdAt: new Date('2025-01-01'),
      connectorMeta: { chain: 'ETH', address: '0x0000000000000000000000000000000000000001' },
      holdings: [
        {
          accountId: 'acc-eth',
          assetId: 'asset-eth',
          quantity: new Decimal('0.5'),
          costBasis: null,
          asset: { kind: 'crypto', currency: 'EUR' },
        },
      ],
      manualBalances: [],
    };
    const lot = {
      accountId: 'acc-eth',
      assetId: 'asset-eth',
      date: new Date('2025-06-01'),
      side: 'buy',
      quantity: new Decimal('1'),
      amount: new Decimal('1600'),
    };
    const { svc } = await makeService({
      accounts: [wallet],
      prices: [{ assetId: 'asset-eth', price: new Decimal('2000'), date: new Date('2026-07-20') }],
      lots: [lot],
    });
    const [account] = (await svc.computeForUser('u1')).accounts;
    expect(account).toMatchObject({ valueEur: '1000.00', gainAbs: '200.00' });
  });

  it('answers zero everywhere with no account', async () => {
    const { svc } = await makeService({ accounts: [], prices: [] });
    const res = await svc.computeForUser('u1');
    expect(res.accounts).toHaveLength(0);
    expect(res.netWorth.net).toBe('0.00');
    expect(res.allocation).toHaveLength(0);
  });
});

describe('ValuationService: edge cases and currencies', () => {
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
  it('reads euro prices only', async () => {
    const { svc } = await makeService({
      accounts: [account({ holdings: [holding()] })],
      prices: [
        {
          assetId: 'asset-etf',
          price: new Decimal('150'),
          date: new Date('2026-07-20'),
          currency: 'USD',
        },
      ],
    });
    const res = await svc.computeForUser('u1');
    // A holding without a EUR price weighs nothing, it does not throw.
    expect(res.accounts[0]!.valueEur).toBe('0.00');
    expect(res.netWorth.net).toBe('0.00');
  });

  it('leaves an account worth zero out of the allocation', async () => {
    const { svc } = await makeService({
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
  it('counts an overdraft as a debt and not as a negative asset', async () => {
    const { svc } = await makeService({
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

  it('adds the lines and the stated balance of one account together', async () => {
    const { svc } = await makeService({
      accounts: [
        account({ holdings: [holding()], manualBalances: [{ balance: new Decimal('250.50') }] }),
      ],
      prices: [{ assetId: 'asset-etf', price: new Decimal('150'), date: new Date('2026-07-20') }],
    });
    const res = await svc.computeForUser('u1');
    // 10 x 150 + 250,50 de liquidites.
    expect(res.accounts[0]!.valueEur).toBe('1750.50');
  });

  it("rounds an account's value to the cent", async () => {
    const { svc } = await makeService({
      accounts: [account({ holdings: [holding({ quantity: new Decimal('3') })] })],
      prices: [
        { assetId: 'asset-etf', price: new Decimal('33.333333'), date: new Date('2026-07-20') },
      ],
    });
    const res = await svc.computeForUser('u1');
    expect(res.accounts[0]!.valueEur).toBe('100.00');
  });

  it('computes no gain percentage on a cost basis of zero', async () => {
    const { svc } = await makeService({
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

  it('sums the cost bases of several lines', async () => {
    const { svc } = await makeService({
      accounts: [
        account({
          holdings: [
            holding({ costBasis: new Decimal('1000') }),
            holding({ costBasis: new Decimal('1000') }),
          ],
        }),
      ],
      // A cost is stored to the cent, a price to eight decimals: the half-cents are here.
      prices: [
        { assetId: 'asset-etf', price: new Decimal('150.0005'), date: new Date('2026-07-20') },
      ],
    });
    const res = await svc.computeForUser('u1');
    // 3000,01 - 2000 : the cent survives the addition of two half-cents.
    expect(res.accounts[0]!.gainAbs).toBe('1000.01');
  });
});

describe('ValuationService: property and loans', () => {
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

  it('a property feeds the gross and the real-estate class', async () => {
    const { svc } = await makeService(fixtures());
    const res = await svc.computeForUser('u1');
    const house = res.accounts.find((a) => a.id === 'acc-house')!;
    expect(house.valueEur).toBe('300000.00');
    expect(house.assetClass).toBe('real_estate');
    // Real estate + livret count towards gross; the loan does not.
    expect(res.netWorth.gross).toBe('320000.00');
    const realEstate = res.allocation.find((a) => a.assetClass === 'real_estate')!;
    expect(realEstate.valueEur).toBe('300000.00');
  });

  it('a loan lowers the net (net = gross - liabilities) without inflating the gross', async () => {
    const { svc } = await makeService(fixtures());
    const res = await svc.computeForUser('u1');
    const loan = res.accounts.find((a) => a.id === 'acc-loan')!;
    // Loan shows as a negative contribution.
    expect(loan.valueEur).toBe('-180000.00');
    expect(res.netWorth.gross).toBe('320000.00');
    expect(res.netWorth.liabilities).toBe('180000.00');
    expect(res.netWorth.net).toBe('140000.00');
  });

  it('leaves the loan out of the allocation, which still sums to 100%', async () => {
    const { svc } = await makeService(fixtures());
    const res = await svc.computeForUser('u1');
    // Only asset classes appear (cash + real_estate); the loan is excluded.
    expect(res.allocation.map((a) => a.assetClass).sort()).toEqual(['cash', 'real_estate']);
    const totalPct = res.allocation.reduce((s, a) => s + a.pct, 0);
    expect(totalPct).toBeCloseTo(100, 6);
    const totalVal = res.allocation.reduce((s, a) => s + Number(a.valueEur), 0);
    expect(totalVal).toBeCloseTo(320000, 6);
  });
});
