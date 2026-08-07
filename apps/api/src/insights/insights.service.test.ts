import { describe, it, expect } from 'vitest';
import { InsightsService } from './insights.service';

/**
 * The insight cards are the valuation totals with the marker taken off: a card is a
 * ready-to-render string, so nothing outside it can qualify the figure it shows. When
 * a line has no known price it weighs zero in those totals, and the three cards that
 * rest on them (net worth, unrealized gain, dominant class) have to say it themselves.
 */

const PRICED = { pricedHoldings: 4, unpricedHoldings: 0, asOf: '2026-03-02' };

/** One row as `transaction.groupBy` answers it for the biggest-expenses card. */
interface ExpenseGroup {
  label: string;
  _sum: { amount: string };
  _count: { _all: number };
}

function makeService(
  pricing: { pricedHoldings: number; unpricedHoldings: number; asOf: string },
  expenses: ExpenseGroup[] = [],
) {
  const prisma = {
    netWorthSnapshot: { findMany: () => Promise.resolve([]) },
    transaction: {
      findMany: () => Promise.resolve([]),
      count: () => Promise.resolve(0),
      groupBy: () => Promise.resolve(expenses),
    },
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

/**
 * The biggest-expenses card used to be the three largest single transactions, and on a
 * property tax paid in two instalments it spent two of its three lines on the same word.
 * Grouping is done in the database; what is checked here is what the card then says
 * about a line that stands for several payments rather than one.
 */
describe('the biggest expenses, grouped on the label', () => {
  const itemsOf = async (expenses: ExpenseGroup[], locale: 'fr' | 'en' = 'fr') => {
    const { cards } = await makeService(PRICED, expenses).build('u1', locale);
    return cards.find((c) => c.id === 'top-expense')?.items;
  };

  it('names how many payments a summed line stands for', async () => {
    const items = await itemsOf([
      { label: 'Taxe foncière', _sum: { amount: '-2330.00' }, _count: { _all: 2 } },
      { label: 'Voyage', _sum: { amount: '-900.00' }, _count: { _all: 1 } },
    ]);
    expect(items?.[0]?.label).toBe('Taxe foncière');
    expect(items?.[0]?.note).toBe('\u00d72');
    expect(items?.[0]?.noteHint).toBe('2 opérations');
    expect(items?.[0]?.value).toContain('2');
    // A line standing for one payment says nothing extra.
    expect(items?.[1]?.label).toBe('Voyage');
    expect(items?.[1]?.note).toBeUndefined();
  });

  it('says the same in English', async () => {
    const items = await itemsOf(
      [{ label: 'Property tax', _sum: { amount: '-2330.00' }, _count: { _all: 2 } }],
      'en',
    );
    expect(items?.[0]?.note).toBe('\u00d72');
    expect(items?.[0]?.noteHint).toBe('2 transactions');
  });

  it('never repeats a label', async () => {
    const items = await itemsOf([
      { label: 'Taxe foncière', _sum: { amount: '-2330.00' }, _count: { _all: 2 } },
      { label: 'Voyage', _sum: { amount: '-900.00' }, _count: { _all: 1 } },
      { label: 'Assurance', _sum: { amount: '-620.00' }, _count: { _all: 4 } },
    ]);
    const labels = (items ?? []).map((i) => i.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
