import { describe, it, expect } from 'vitest';
import { Decimal } from 'decimal.js';
import { emptyDatabase } from '../common/test-db';
import { InsightsService } from './insights.service';

/**
 * The insight cards are the valuation totals with the marker taken off: a card is a
 * ready-to-render string, so nothing outside it can qualify the figure it shows. When
 * a line has no known price it weighs zero in those totals, and the three cards that
 * rest on them (net worth, unrealized gain, dominant class) have to say it themselves.
 */

const PRICED = { pricedHoldings: 4, unpricedHoldings: 0, asOf: '2026-03-02' };

/**
 * One outflow of the reader, as the biggest-expenses card now reads them.
 *
 * Whole rows and no longer groups the database had already summed: what counts as
 * spending is `countedTransactions`, which pairs the two legs of a transfer between the
 * reader's own accounts before counting anything, so it reads the label, the date and the
 * account as well as the amount. `n` is how many payments the fixture means by one line,
 * and `expand` writes that many rows out.
 */
interface Expense {
  label: string;
  amount: string;
  n?: number;
  daysAgo?: number;
}

/** The fixture's lines as rows: one per payment, all on one account and one day. */
function expand(expenses: Expense[]) {
  return expenses.flatMap((e, i) =>
    Array.from({ length: e.n ?? 1 }, (_, k) => ({
      id: `tx-${i}-${k}`,
      accountId: 'courant-1',
      date: new Date(Date.now() - (e.daysAgo ?? 30) * 86_400_000),
      amount: new Decimal(e.amount).div(e.n ?? 1).toString(),
      label: e.label,
      categoryId: null,
      searchText: e.label,
      dedupHash: `tx-${i}-${k}`,
    })),
  );
}

async function makeService(
  pricing: { pricedHoldings: number; unpricedHoldings: number; asOf: string },
  expenses: Expense[] = [],
  snapshots: { date: Date; net: string }[] = [],
  topClass = 'equity',
) {
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'u1', email: 'u1@example.test', username: 'u1', passwordHash: 'x' }]);
  await seed('Account', [
    { id: 'courant-1', userId: 'u1', name: 'Compte courant', type: 'checking' },
  ]);
  await seed('Transaction', expand(expenses));
  await seed(
    'NetWorthSnapshot',
    snapshots.map((s) => ({
      userId: 'u1',
      date: s.date,
      gross: s.net,
      liabilities: '0',
      net: s.net,
    })),
  );
  const valuation = {
    computeForUser: () =>
      Promise.resolve({
        netWorth: { gross: '10000.00', liabilities: '0.00', net: '10000.00' },
        allocation: [{ assetClass: topClass, valueEur: '8000.00', pct: 80 }],
        accounts: [
          { valueEur: '10000.00', cashEur: '1000.00', gainAbs: '1000.00', gainPct: 12.5 },
          { valueEur: '0.00', gainAbs: null, gainPct: null },
        ],
        pricing,
      }),
  };
  return new InsightsService(db, valuation as never);
}

async function detailsOf(
  pricing: { pricedHoldings: number; unpricedHoldings: number; asOf: string },
  locale: 'fr' | 'en' = 'fr',
): Promise<Record<string, string>> {
  const { cards } = await (await makeService(pricing)).build('u1', locale);
  return Object.fromEntries(cards.map((c) => [c.id, c.detail]));
}

describe('insight cards resting on an understated total', () => {
  it('says nothing extra while every line is priced', async () => {
    const d = await detailsOf(PRICED);
    expect(d['net-worth']).toBe('Réparti sur 2 comptes.');
    expect(d['investment-gain']).not.toMatch(/sans cours/);
    expect(d['allocation']).not.toMatch(/sans cours/);
  });

  it('rates the gain on what the lines cost, leaving the cash pocket out', async () => {
    // 10 000 of value, 1 000 of it cash and 1 000 gained: the lines cost 8 000.
    const d = await detailsOf(PRICED);
    expect(d['investment-gain']).toMatch(/12,5/);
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
 * Three largest single transactions rather than three largest groups, and a property tax
 * paid in two instalments spends two of the card's three lines on the same word. What is
 * checked here is what the card says about a line standing for several payments rather
 * than one; that the transfer between the reader's own accounts is not on the card at all
 * is pinned in transactions/counted-transactions.test.ts, beside the four other screens
 * that read the same rule.
 */
describe('the biggest expenses, grouped on the label', () => {
  const itemsOf = async (expenses: Expense[], locale: 'fr' | 'en' = 'fr') => {
    const { cards } = await (await makeService(PRICED, expenses)).build('u1', locale);
    return cards.find((c) => c.id === 'top-expense')?.items;
  };

  it('names how many payments a summed line stands for', async () => {
    const items = await itemsOf([
      { label: 'Taxe foncière', amount: '-2330.00', n: 2 },
      { label: 'Voyage', amount: '-900.00' },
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
    const items = await itemsOf([{ label: 'Property tax', amount: '-2330.00', n: 2 }], 'en');
    expect(items?.[0]?.note).toBe('\u00d72');
    expect(items?.[0]?.noteHint).toBe('2 transactions');
  });

  it('counts the last year only, and says so', async () => {
    const { cards } = await (
      await makeService(PRICED, [
        { label: 'Voyage', amount: '-900.00' },
        { label: 'Toiture', amount: '-15000.00', daysAgo: 400 },
      ])
    ).build('u1', 'fr');
    const top = cards.find((c) => c.id === 'top-expense');
    expect(top?.title).toBe('Plus grosses dépenses sur 1 an');
    expect(top?.items?.map((i) => i.label)).toEqual(['Voyage']);
    expect(cards.find((c) => c.id === 'top-category')?.title).toBe(
      'Postes de dépense principaux sur 1 an',
    );
  });

  it('never repeats a label', async () => {
    const items = await itemsOf([
      { label: 'Taxe foncière', amount: '-2330.00', n: 2 },
      { label: 'Voyage', amount: '-900.00' },
      { label: 'Assurance', amount: '-620.00', n: 4 },
    ]);
    const labels = (items ?? []).map((i) => i.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

/**
 * The card is titled after a year and measured over whatever history there is. On a
 * reader whose first snapshot is three weeks old that is three weeks, and a card that
 * still said "1 an" beside a wealth pill naming the day would be the two of them
 * disagreeing about the same measure on the same screen.
 */
describe('the year-change card and the history it really covers', () => {
  const DAY = 86_400_000;

  /** Two points, the first `days` back, both ending on today's valuation. */
  function history(days: number) {
    return [
      { date: new Date(Date.now() - days * DAY), net: '100000' },
      { date: new Date(), net: '105000' },
    ];
  }

  async function yearCard(days: number, locale: 'fr' | 'en' = 'fr') {
    const { cards } = await (await makeService(PRICED, [], history(days))).build('u1', locale);
    return cards.find((c) => c.id === 'year-change');
  }

  /** The first point's day, in the day-first order both languages are written in here. */
  function written(days: number) {
    const [y, m, d] = new Date(Date.now() - days * DAY).toISOString().slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
  }

  it('names the day it measures from on a history younger than a year', async () => {
    expect((await yearCard(21))?.title).toBe(`Évolution depuis le ${written(21)}`);
  });

  it('keeps the plain title once the history reaches past the year', async () => {
    expect((await yearCard(400))?.title).toBe('Évolution sur 1 an');
  });

  it('names the day in English too', async () => {
    expect((await yearCard(21, 'en'))?.title).toBe(`Change since ${written(21)}`);
  });
});

/**
 * The subject of this sentence is a whole phrase chosen at runtime, and half of those
 * phrases are plural in one language or the other. A fixture whose dominant class happens
 * to be singular proves nothing, so every case here is one whose verb has to move.
 */
describe('the dominant-class sentence', () => {
  async function allocationDetail(topClass: string, locale: 'fr' | 'en') {
    const { cards } = await (await makeService(PRICED, [], [], topClass)).build('u1', locale);
    return cards.find((c) => c.id === 'allocation')!.detail;
  }

  it('agrees with a plural subject', async () => {
    expect(await allocationDetail('cash', 'fr')).toMatch(
      /^Les liquidités pèsent le plus dans votre patrimoine \(/,
    );
    expect(await allocationDetail('collectible', 'fr')).toMatch(
      /^Les objets & collections pèsent /,
    );
    expect(await allocationDetail('bonds', 'en')).toMatch(
      /^Bonds and loans weigh the most in your wealth \(/,
    );
  });

  it('agrees with a singular subject', async () => {
    expect(await allocationDetail('real_estate', 'fr')).toMatch(
      /^L'immobilier pèse le plus dans votre patrimoine \(/,
    );
    expect(await allocationDetail('cash', 'en')).toMatch(/^Cash weighs the most in your wealth \(/);
  });

  it('keeps the singular verb for a class it does not know', async () => {
    expect(await allocationDetail('equity', 'fr')).toMatch(/^equity pèse le plus /);
  });
});
