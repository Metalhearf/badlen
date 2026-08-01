import { describe, it, expect } from 'vitest';
import { InsightsService } from './insights.service';

/**
 * The insight cards are the valuation totals with the marker taken off: a card is a
 * ready-to-render string, so nothing outside it can qualify the figure it shows. When
 * a line has no known price it weighs zero in those totals, and the three cards that
 * rest on them (net worth, unrealized gain, dominant class) have to say it themselves.
 */

const PRICED = { pricedHoldings: 4, unpricedHoldings: 0, asOf: '2026-03-02' };

function makeService(pricing: { pricedHoldings: number; unpricedHoldings: number; asOf: string }) {
  const prisma = {
    netWorthSnapshot: { findMany: () => Promise.resolve([]) },
    transaction: { findMany: () => Promise.resolve([]), count: () => Promise.resolve(0) },
  };
  const valuation = {
    computeForUser: () =>
      Promise.resolve({
        netWorth: { gross: '10000.00', liabilities: '0.00', net: '10000.00' },
        allocation: [{ assetClass: 'equity', valueEur: '8000.00', pct: 80 }],
        accounts: [
          { valueEur: '10000.00', gainAbs: '1000.00', gainPct: 11.1 },
          { valueEur: '0.00', gainAbs: null, gainPct: null },
        ],
        pricing,
      }),
  };
  const categories = { summary: () => Promise.resolve([]) };
  return new InsightsService(prisma as never, valuation as never, categories as never);
}

async function detailsOf(
  pricing: { pricedHoldings: number; unpricedHoldings: number; asOf: string },
  locale: 'fr' | 'en' = 'fr',
): Promise<Record<string, string>> {
  const { cards } = await makeService(pricing).build('u1', locale);
  return Object.fromEntries(cards.map((c) => [c.id, c.detail]));
}

describe('insight cards resting on an understated total', () => {
  it('says nothing extra while every line is priced', async () => {
    const d = await detailsOf(PRICED);
    expect(d['net-worth']).toBe('Réparti sur 2 comptes.');
    expect(d['investment-gain']).not.toMatch(/sans cours/);
    expect(d['allocation']).not.toMatch(/sans cours/);
  });

  it('names the missing lines on each card built from the totals', async () => {
    const d = await detailsOf({ pricedHoldings: 2, unpricedHoldings: 2, asOf: '2026-03-02' });
    expect(d['net-worth']).toBe(
      "Réparti sur 2 comptes. 2 lignes sans cours n'y sont pas comptées.",
    );
    expect(d['investment-gain']).toMatch(/2 lignes sans cours n'y sont pas comptées\.$/);
    expect(d['allocation']).toMatch(/2 lignes sans cours n'y sont pas comptées\.$/);
  });

  it('agrees in number for a single missing line', async () => {
    const d = await detailsOf({ pricedHoldings: 3, unpricedHoldings: 1, asOf: '2026-03-02' });
    expect(d['net-worth']).toBe("Réparti sur 2 comptes. 1 ligne sans cours n'y est pas comptée.");
  });

  it('says it in the reader language', async () => {
    const one = await detailsOf(
      { pricedHoldings: 3, unpricedHoldings: 1, asOf: '2026-03-02' },
      'en',
    );
    expect(one['net-worth']).toBe(
      'Spread across 2 accounts. 1 line with no price is not counted in it.',
    );
    const many = await detailsOf(
      { pricedHoldings: 2, unpricedHoldings: 2, asOf: '2026-03-02' },
      'en',
    );
    expect(many['net-worth']).toBe(
      'Spread across 2 accounts. 2 lines with no price are not counted in it.',
    );
  });
});
