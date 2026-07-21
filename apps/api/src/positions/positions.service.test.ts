import { describe, it, expect, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { PositionsService } from './positions.service';

/**
 * Faux PrismaService minimal: le service ne lit que holding.findMany et
 * priceHistory.findMany. Les montants sont des Decimal comme chez Prisma.
 */
function makeService(fixtures: { holdings: unknown[]; prices: unknown[] }) {
  const prisma = {
    holding: { findMany: vi.fn().mockResolvedValue(fixtures.holdings) },
    priceHistory: { findMany: vi.fn().mockResolvedValue(fixtures.prices) },
  };
  return { svc: new PositionsService(prisma as never), prisma };
}

describe('PositionsService.computeForUser', () => {
  // Deux lignes: un ETF (avec cout de revient) et une crypto (sans).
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
    // Prix triés date desc (comme la requête). Le premier par actif = le cours courant.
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
    // 10 x 150 = 1500, cout de revient 1000 -> +500 (+50%), PRU = 1000/10 = 100.
    expect(etf.value).toBe(1500);
    expect(etf.price).toBe(150);
    expect(etf.costBasisUnit).toBe(100);
    expect(etf.gainAbs).toBe(500);
    expect(etf.gainPct).toBeCloseTo(50, 6);
    // Sparkline: qty x prix, du plus ancien au plus recent.
    expect(etf.spark).toEqual([1400, 1500]);

    const btc = res.positions.find((p) => p.id === 'h-btc')!;
    // 0.5 x 2000 = 1000, aucun cout de revient.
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
});
