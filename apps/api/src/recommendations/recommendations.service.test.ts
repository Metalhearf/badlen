import { describe, it, expect, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { RecommendationsService } from './recommendations.service';

/**
 * Builds the service with faked ValuationService, PositionsService and Prisma.
 * Trade dates are generated relative to now so the "last 12 months" window stays
 * valid over time.
 */
function makeService() {
  const now = new Date();
  // Seven distinct recent months of buys -> "regular" investing.
  const buys = Array.from({ length: 7 }, (_, i) => ({
    date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)),
  }));

  const userVal = {
    netWorth: { gross: '100000', liabilities: '0', net: '100000' },
    allocation: [
      { assetClass: 'equities', valueEur: '65000', pct: 65 },
      { assetClass: 'cash', valueEur: '30000', pct: 30 },
      { assetClass: 'crypto', valueEur: '5000', pct: 5 },
    ],
    accounts: [
      {
        id: 'pea-1',
        name: 'PEA',
        type: 'pea',
        institution: null,
        assetClass: 'equities',
        valueEur: '65000.00',
        gainAbs: null,
        gainPct: null,
        costBasis: null,
        archived: false,
        openedAt: '2015-01-01', // well past the 5-year PEA threshold
      },
      {
        id: 'btc-1',
        name: 'BTC',
        type: 'crypto_wallet',
        institution: null,
        assetClass: 'crypto',
        valueEur: '5000.00',
        gainAbs: null,
        gainPct: null,
        costBasis: null,
        archived: false,
        openedAt: null,
      },
    ],
  };

  const posVal = {
    summary: { unrealized: 0, realized: 0, total: 0 },
    positions: [
      { name: 'Amundi MSCI World', weight: 70 },
      { name: 'Bitcoin', weight: 30 },
    ],
  };

  const prisma = {
    trade: { findMany: vi.fn().mockResolvedValue(buys) },
    // 24000 total over the window -> 2000/month. Cash 30000 covers ~15 months.
    transaction: {
      findMany: vi.fn().mockResolvedValue([{ amount: new Decimal('-24000') }]),
    },
    holding: {
      findMany: vi.fn().mockResolvedValue([{ feesTotal: new Decimal('500') }]),
    },
  };
  const valuation = { computeForUser: vi.fn().mockResolvedValue(userVal) };
  const positions = { computeForUser: vi.fn().mockResolvedValue(posVal) };

  const svc = new RecommendationsService(prisma as never, valuation as never, positions as never);
  return { svc };
}

describe('RecommendationsService.build', () => {
  it('flags concentration, orders worst-first and scores the portfolio', async () => {
    const { svc } = makeService();
    const res = await svc.build('user-1');

    const byId = Object.fromEntries(res.recommendations.map((r) => [r.id, r]));

    // Concentration: top line 70% -> warning with a French-formatted metric.
    expect(byId['diversification']?.severity).toBe('warning');
    expect(byId['diversification']?.metric).toBe('70,0 %');

    // Liquidity: 30000 cash / 2000 monthly ~= 15 months -> healthy.
    expect(byId['liquidity']?.severity).toBe('good');

    // Regularity: 7 of the last 12 months -> good.
    expect(byId['regularity']?.severity).toBe('good');
    expect(byId['regularity']?.metric).toBe('7/12 mois');

    // Crypto at exactly 5% of assets -> notable (info).
    expect(byId['crypto']?.severity).toBe('info');

    // Matured PEA -> good tax card keyed by account id.
    expect(byId['tax-pea-1']?.severity).toBe('good');

    // Fees card present (informational, no severity gate).
    expect(byId['fees']).toBeDefined();

    // Worst-first ordering: the first card is the warning.
    expect(res.recommendations[0]!.severity).toBe('warning');

    // Score = mean of applied dimension healths (0.35,1,1,0.8,1) * 100 = 83.
    expect(res.score).toBe(83);
  });

  it('writes the same cards in English, with English punctuation', async () => {
    const { svc } = makeService();
    const res = await svc.build('user-1', 'en');
    const byId = Object.fromEntries(res.recommendations.map((r) => [r.id, r]));

    expect(byId['diversification']?.title).toBe('High concentration');
    expect(byId['diversification']?.metric).toBe('70.0 %');
    expect(byId['regularity']?.metric).toBe('7/12 months');
    expect(byId['tax-pea-1']?.title).toBe('PEA is tax-mature');
    // The severities and the score are language-independent.
    expect(byId['diversification']?.severity).toBe('warning');
    expect(res.score).toBe(83);
  });

  it('phrases every card it can produce in both languages', async () => {
    const { svc } = makeService();
    const [fr, en] = await Promise.all([svc.build('user-1', 'fr'), svc.build('user-1', 'en')]);

    expect(en.recommendations.map((r) => r.id)).toEqual(fr.recommendations.map((r) => r.id));
    for (const [i, card] of en.recommendations.entries()) {
      const other = fr.recommendations[i]!;
      expect(card.title, `title of ${card.id}`).not.toBe('');
      expect(card.detail, `detail of ${card.id}`).not.toBe('');
      // A card left untranslated would read identically in both languages. PEA
      // keeps its French name, so only the detail sentence is compared.
      expect(card.detail, `detail of ${card.id} is untranslated`).not.toBe(other.detail);
    }
  });

  it('returns a perfect score and no cards for an empty portfolio', async () => {
    const prisma = {
      trade: { findMany: vi.fn().mockResolvedValue([]) },
      transaction: { findMany: vi.fn().mockResolvedValue([]) },
      holding: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const valuation = {
      computeForUser: vi.fn().mockResolvedValue({
        netWorth: { gross: '0', liabilities: '0', net: '0' },
        allocation: [],
        accounts: [],
      }),
    };
    const positions = {
      computeForUser: vi.fn().mockResolvedValue({
        summary: { unrealized: 0, realized: 0, total: 0 },
        positions: [],
      }),
    };
    const svc = new RecommendationsService(prisma as never, valuation as never, positions as never);

    const res = await svc.build('user-1');
    expect(res.recommendations).toHaveLength(0);
    expect(res.score).toBe(100);
  });
});
