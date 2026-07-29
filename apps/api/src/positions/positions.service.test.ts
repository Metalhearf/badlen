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

  it('somme la plus-value latente (realise = 0) dans le resume', async () => {
    const { svc } = makeService(fixtures());
    const res = await svc.computeForUser('u1');
    expect(res.summary.unrealized).toBe(500);
    expect(res.summary.realized).toBe(0);
    expect(res.summary.total).toBe(500);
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
    expect(res.summary).toEqual({ unrealized: 0, realized: 0, total: 0 });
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
});
