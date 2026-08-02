import { describe, it, expect, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { PositionsService } from './positions.service';

/**
 * Minimal fake PrismaService: the summary reads holding.findMany,
 * priceHistory.findMany and trade.findMany. Amounts are Decimal like in Prisma.
 */
function makeService(fixtures: { holdings: unknown[]; prices: unknown[]; trades?: unknown[] }) {
  const prisma = {
    holding: { findMany: vi.fn().mockResolvedValue(fixtures.holdings) },
    priceHistory: { findMany: vi.fn().mockResolvedValue(fixtures.prices) },
    trade: {
      findMany: vi.fn().mockResolvedValue(fixtures.trades ?? []),
      groupBy: vi.fn().mockResolvedValue([]),
    },
  };
  return { svc: new PositionsService(prisma as never), prisma };
}

describe('PositionsService.computeForUser', () => {
  // Two lines: an ETF (with cost basis) and a crypto (without).
  function fixtures() {
    const holdings = [
      {
        id: 'h-etf',
        assetId: 'a-etf',
        quantity: new Decimal('10'),
        costBasis: new Decimal('1000'),
        asset: { name: 'Amundi MSCI World', ticker: 'CW8', isin: 'LU1681043599', kind: 'etf' },
        account: { name: 'PEA', type: 'pea' },
      },
      {
        id: 'h-btc',
        assetId: 'a-btc',
        quantity: new Decimal('0.5'),
        costBasis: null,
        asset: { name: 'Bitcoin', ticker: 'BTC', isin: null, kind: 'crypto' },
        account: { name: 'Portefeuille BTC', type: 'crypto_wallet' },
      },
    ];
    // Prices sorted by date desc (like the query). The first per asset = the current price.
    const prices = [
      { assetId: 'a-etf', price: new Decimal('150'), date: new Date('2026-07-20') },
      { assetId: 'a-etf', price: new Decimal('140'), date: new Date('2026-07-19') },
      { assetId: 'a-btc', price: new Decimal('2000'), date: new Date('2026-07-20') },
    ];
    return { holdings, prices };
  }

  it('calcule les valeurs, PRU et plus-value par ligne', async () => {
    const { svc } = makeService(fixtures());
    const res = await svc.computeForUser('u1');

    const etf = res.positions.find((p) => p.id === 'h-etf')!;
    // 10 x 150 = 1500, cost basis 1000 -> +500 (+50%), unit cost = 1000/10 = 100.
    expect(etf.value).toBe(1500);
    expect(etf.price).toBe(150);
    expect(etf.costBasisUnit).toBe(100);
    expect(etf.gainAbs).toBe(500);
    expect(etf.gainPct).toBeCloseTo(50, 6);
    // Sparkline: qty x price, from oldest to newest.
    expect(etf.spark).toEqual([1400, 1500]);

    const btc = res.positions.find((p) => p.id === 'h-btc')!;
    // 0.5 x 2000 = 1000, no cost basis.
    expect(btc.value).toBe(1000);
    expect(btc.costBasisUnit).toBeNull();
    expect(btc.gainAbs).toBeNull();
    expect(btc.gainPct).toBeNull();
  });

  it('echantillonne la courbe a 40 points sur une longue histoire', async () => {
    // 200 daily prices, and the row still carries 40 points: the first and the last are
    // kept, and every point is the quantity times the price of the day it was picked.
    // The rows are picked before being valued rather than after, so this pins the two
    // orders together: 40 numbers, the same 40 numbers.
    const prices = [];
    for (let d = 0; d < 200; d++) {
      prices.push({
        assetId: 'a-etf',
        price: new Decimal(100 + d),
        date: new Date(2026, 0, 1 + d),
      });
    }
    const { svc } = makeService({
      holdings: [
        {
          id: 'h-etf',
          assetId: 'a-etf',
          quantity: new Decimal('2'),
          costBasis: null,
          asset: { name: 'ETF', ticker: 'E', isin: null, kind: 'etf' },
          account: { name: 'PEA', type: 'pea' },
        },
      ],
      // The service reads them newest first.
      prices: [...prices].reverse(),
    });
    const res = await svc.computeForUser('u1');
    const spark = res.positions[0]!.spark;
    expect(spark).toHaveLength(40);
    // Oldest first: 2 x 100. Newest last: 2 x 299.
    expect(spark[0]).toBe(200);
    expect(spark.at(-1)).toBe(598);
    // Evenly spaced over the 200 days, so every point is a day's price doubled.
    for (const [i, value] of spark.entries()) {
      const picked = Math.round((i * 199) / 39);
      expect(value).toBe(2 * (100 + picked));
    }
  });

  it('rend les valeurs stockees pour le formulaire de correction, non les valeurs affichees', async () => {
    // A crypto quantity with eighteen decimals and a cost basis that does not divide:
    // what the row displays is rounded twice (the quantity through a float, the PRU
    // through a division), so the correction form starts from the stored strings.
    const { svc } = makeService({
      holdings: [
        {
          id: 'h-btc',
          assetId: 'a-btc',
          quantity: new Decimal('0.123456789012345678'),
          costBasis: new Decimal('1000.01'),
          feesTotal: new Decimal('12.30'),
          asset: { name: 'Bitcoin', ticker: 'BTC', isin: null, kind: 'crypto', ter: null },
          account: { name: 'Portefeuille', type: 'crypto_wallet' },
        },
      ],
      prices: [{ assetId: 'a-btc', price: new Decimal('90000'), date: new Date('2026-07-20') }],
    });
    const row = (await svc.computeForUser('u1')).positions[0]!;
    expect(row.editable).toEqual({
      quantity: '0.123456789012345678',
      costBasis: '1000.01',
      feesTotal: '12.3',
      ter: null,
      entryDate: null,
    });
    // The displayed PRU is a rounded division of the two: saving it back as the cost
    // basis would move the line by a few cents on every visit.
    expect(row.costBasisUnit).toBe(8100.08);
  });

  it('porte le TER du fonds dans les valeurs corrigeables', async () => {
    const { svc } = makeService({
      holdings: [
        {
          id: 'h-etf',
          assetId: 'a-etf',
          quantity: new Decimal('10'),
          costBasis: null,
          asset: { name: 'ETF', ticker: 'E', isin: null, kind: 'etf', ter: new Decimal('0.38') },
          account: { name: 'PEA', type: 'pea' },
        },
      ],
      prices: [],
    });
    const row = (await svc.computeForUser('u1')).positions[0]!;
    expect(row.editable).toEqual({
      quantity: '10',
      costBasis: null,
      feesTotal: null,
      ter: '0.38',
      entryDate: null,
    });
  });

  it('somme la plus-value latente, et laisse le realise inconnu sans lot date', async () => {
    // Nothing in the product writes a dated lot, so a reader who typed their lines
    // by hand has none. Answering 0 would tell them they sold nothing at a gain.
    const { svc } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    expect(res.summary.unrealized).toBe(500);
    expect(res.summary.realized).toBeNull();
    expect(res.summary.total).toBeNull();
  });

  it('calcule des poids qui totalisent ~100 %', async () => {
    const { svc } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    // 1500 + 1000 = 2500 -> 60% / 40%.
    const total = res.positions.reduce((s, p) => s + p.weight, 0);
    expect(total).toBeCloseTo(100, 6);
    expect(res.positions.find((p) => p.id === 'h-etf')!.weight).toBeCloseTo(60, 6);
    expect(res.positions.find((p) => p.id === 'h-btc')!.weight).toBeCloseTo(40, 6);
  });

  it('trie les positions par valeur decroissante', async () => {
    const { svc } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    expect(res.positions.map((p) => p.id)).toEqual(['h-etf', 'h-btc']);
  });

  it('renvoie un resume a zero sans position', async () => {
    const { svc } = makeService({ holdings: [], prices: [] });
    const res = await svc.computeForUser('u1');
    expect(res.positions).toHaveLength(0);
    expect(res.summary).toEqual({ unrealized: 0, realized: null, total: null });
  });

  it('calcule la plus-value realisee en cout moyen (achat, achat, vente)', async () => {
    // Buy 10 @ 1000, buy 10 @ 1400 -> qty 20, cost 2400, avg cost 120.
    // Sell 10 @ 1500 -> realized = 1500 - 120*10 = 300.
    const trades = [
      {
        assetId: 'a-etf',
        side: 'buy',
        quantity: new Decimal('10'),
        amount: new Decimal('1000'),
        date: new Date('2020-01-01'),
      },
      {
        assetId: 'a-etf',
        side: 'buy',
        quantity: new Decimal('10'),
        amount: new Decimal('1400'),
        date: new Date('2021-01-01'),
      },
      {
        assetId: 'a-etf',
        side: 'sell',
        quantity: new Decimal('10'),
        amount: new Decimal('1500'),
        date: new Date('2023-01-01'),
      },
    ];
    const { svc } = makeService({ holdings: [], prices: [], trades });
    const res = await svc.computeForUser('u1');
    expect(res.summary.realized).toBe(300);
    // No holdings -> unrealized 0, total = realized.
    expect(res.summary.unrealized).toBe(0);
    expect(res.summary.total).toBe(300);
  });

  it('ignore les ventes sans achat prealable', async () => {
    const trades = [
      {
        assetId: 'a-btc',
        side: 'sell',
        quantity: new Decimal('1'),
        amount: new Decimal('500'),
        date: new Date('2022-01-01'),
      },
    ];
    const { svc } = makeService({ holdings: [], prices: [], trades });
    const res = await svc.computeForUser('u1');
    expect(res.summary.realized).toBe(0);
    expect(res.summary.total).toBe(0);
  });

  it('distingue un zero realise dun realise inconnu', async () => {
    // Lots on file but never a sell: zero is what the lots say, and it is stated.
    const buyOnly = [
      {
        assetId: 'a-etf',
        side: 'buy',
        quantity: new Decimal('10'),
        amount: new Decimal('1000'),
        date: new Date('2020-01-01'),
      },
    ];
    const held = await makeService({ ...fixtures(), trades: buyOnly }).svc.computeForUser('u1');
    expect(held.summary.realized).toBe(0);
    expect(held.summary.total).toBe(500);

    // Same portfolio, no lot at all: the figure is not zero, it is unknown.
    const typed = await makeService(fixtures()).svc.computeForUser('u1');
    expect(typed.summary.realized).toBeNull();
    expect(typed.summary.total).toBeNull();
  });
});

/**
 * The row carries two fee figures and they measure two different things. `feesTotal` is
 * the cumulative brokerage cost the reader typed on the line, in euros; `ter` is the
 * fund's ongoing charges, an annual percentage stored on the Asset. The comment on
 * `feesTotal` called it "cumulative cost of ownership (TER + fees)", which told a reader
 * the euro figure already carried the charges, and the fees page reads the two off this
 * same row as disjoint quantities. These pin the disjunction from the side that produces
 * the row: one line where both are set, with values chosen so any folding of one into the
 * other lands on a number no assertion here allows.
 */
describe('the two fee figures of a position row', () => {
  const withBoth = () => ({
    holdings: [
      {
        id: 'h-etf',
        assetId: 'a-etf',
        quantity: new Decimal('200'),
        costBasis: new Decimal('28000'),
        feesTotal: new Decimal('12.00'),
        asset: { name: 'ETF', ticker: 'E', isin: null, kind: 'etf', ter: new Decimal('0.2') },
        account: { name: 'PEA', type: 'pea' },
      },
    ],
    prices: [{ assetId: 'a-etf', price: new Decimal('150'), date: new Date('2026-07-20') }],
  });

  it('reports the typed fees and the fund charges as two separate figures', async () => {
    const row = (await makeService(withBoth()).svc.computeForUser('u1')).positions[0]!;

    // 200 x 150 = 30 000 of value, 0.2% of which is 60 a year of charges nobody typed.
    expect(row.value).toBe(30000);
    expect(row.feesTotal).toBe(12);
    expect(row.ter).toBe(0.2);
    // What a row that really carried "TER + fees" would have answered: the charges of one
    // year on top of the typed fees, or the charges alone on a line with nothing typed.
    expect(row.feesTotal).not.toBe(72);
    expect(row.feesTotal).not.toBe(60);
    // The correction form prefills two fields from two columns, and neither is derived
    // from the other: 12 stays a euro amount and 0.2 stays a percentage.
    expect(row.editable.feesTotal).toBe('12');
    expect(row.editable.ter).toBe('0.2');
  });

  it('leaves the euro figure null on a line whose only fee fact is the fund charge', async () => {
    const f = withBoth();
    const holding = { ...(f.holdings[0] as Record<string, unknown>), feesTotal: null };
    const row = (await makeService({ ...f, holdings: [holding] }).svc.computeForUser('u1'))
      .positions[0]!;

    // Null, not 60, and not 0 either: the reader typed no brokerage fee, and the 0.2%
    // the fund charges has never been turned into euros already paid anywhere.
    expect(row.feesTotal).toBeNull();
    expect(row.ter).toBe(0.2);
    expect(row.value).toBe(30000);
  });
});
