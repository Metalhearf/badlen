// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { transactionSearchText } from '@badlen/shared';
import type { Db } from '../prisma/db';
import type { ValuationService } from '../accounts/valuation.service';
import type { RealEstateService } from '../real-estate/real-estate.service';
import type { PositionsService } from '../positions/positions.service';
import { emptyDatabase } from '../common/test-db';
import { firstOfMonthUtc, lastOfMonthUtc, subMonths, ymd } from '../common/date-utc';
import { BudgetService } from '../budget/budget.service';
import { CategoriesService } from '../categories/categories.service';
import { InsightsService } from '../insights/insights.service';
import { ProfileService } from '../profile/profile.service';
import { RecommendationsService } from '../recommendations/recommendations.service';
import { averageMonthlyExpenses } from './counted-transactions';

/**
 * One reader, one month, five operations, and the five screens that read them. The
 * account itself is two years old, so the twelve months behind today are all history.
 *
 * The sequence is the audit's: two current accounts, a salary of 2 600 €, 420 € of
 * groceries, 900 € of rent, and 500 € the reader moved from one of their own accounts to
 * the other, filed under no category and labelled the way a French bank labels it. The
 * money that left the reader's hands that month is 1 320 €. The 500 € left one pocket
 * for the other and is nobody's expense.
 *
 * `/budget` says 1 320, its trend chart and its cards asking one question once. What is
 * pinned here is that the readings outside that module say the same thing about the same
 * month, because they ask that same question rather than each holding half of its
 * answer:
 *
 * - the average monthly spend of `/profile`, which counting the transfer puts at
 *   151,67 € a month against the budget's 110,00, a third too high;
 * - `/recommendations`, which divides the reader's cash by that figure, so the months of
 *   emergency fund it states run short on the one number a reader reads to decide
 *   whether they can afford to invest;
 * - the biggest-expenses card of `/insights`, where the transfer takes second place of
 *   three, above the groceries;
 * - `/categories/summary`, which draws the ring beside it and would count the same 500 €
 *   as uncategorised spending.
 *
 * Every expectation below is written against what `/budget` answers rather than against
 * a number typed twice: a figure that agrees with a literal proves nothing about the two
 * screens agreeing with each other.
 */

const USER = 'u1';

/**
 * The month before this one, whole. Two things need it to be a real recent month rather
 * than a fixed date: the twelve-month window the average reads is measured from the
 * clock, and so is the window `/recommendations` reads.
 */
const NOW = new Date();
const MONTH = firstOfMonthUtc(subMonths(NOW, 1));
const on = (day: number) => new Date(Date.UTC(MONTH.getUTCFullYear(), MONTH.getUTCMonth(), day));

/** An operation with the columns the table requires beside the ones a case is about. */
const operation = <T extends { id: string; label: string }>(row: T) => ({
  searchText: transactionSearchText(row.label),
  dedupHash: row.id,
  ...row,
});

const TRANSACTIONS = [
  {
    id: 't1',
    accountId: 'a1',
    date: on(2),
    amount: '2600',
    label: 'Salaire',
    categoryId: null,
  },
  { id: 't2', accountId: 'a1', date: on(12), amount: '-420', label: 'Courses', categoryId: null },
  { id: 't3', accountId: 'a2', date: on(5), amount: '-900', label: 'Loyer', categoryId: null },
  // The two legs of one move between the reader's own accounts.
  {
    id: 't4',
    accountId: 'a1',
    date: on(10),
    amount: '-500',
    label: 'Virement vers Courant B',
    categoryId: null,
  },
  {
    id: 't5',
    accountId: 'a2',
    date: on(10),
    amount: '500',
    label: 'Virement depuis Courant A',
    categoryId: null,
  },
  {
    id: 't0',
    accountId: 'a1',
    date: subMonths(NOW, 24),
    amount: '100',
    label: 'Ouverture',
    categoryId: null,
  },
];

async function world(): Promise<Db> {
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await seed('Account', [
    { id: 'a1', userId: USER, type: 'checking', name: 'Courant A' },
    { id: 'a2', userId: USER, type: 'checking', name: 'Courant B' },
  ]);
  await seed('Transaction', TRANSACTIONS.map(operation));
  return db;
}

/** What `/budget` answers for that whole month: the figure everything else must match. */
async function budgetExpenses(db: Db): Promise<number> {
  const built = await new BudgetService(db).build(
    USER,
    {
      window: 'custom',
      start: ymd(MONTH),
      end: ymd(lastOfMonthUtc(MONTH)),
      monthAligned: 'true',
    } as never,
    NOW,
    'fr',
  );
  return Number(built.expenses);
}

/** Twenty thousand euros, all of it cash: enough for a profile and for a reserve. */
const CASH = 20_000;

const valuationOf = (cash: number) =>
  ({
    computeForUser: async () => ({
      netWorth: { gross: String(cash), liabilities: '0', net: String(cash) },
      allocation: [{ assetClass: 'cash', valueEur: String(cash), pct: 100 }],
      accounts: [
        {
          id: 'a1',
          name: 'Courant A',
          type: 'checking',
          institution: null,
          assetClass: 'cash',
          valueEur: `${cash}.00`,
          gainAbs: null,
          gainPct: null,
          costBasis: null,
          archived: false,
          openedAt: null,
        },
      ],
      pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
    }),
  }) as unknown as ValuationService;

const valuation = valuationOf(CASH);

const realEstate = {
  computeForUser: async () => ({ loans: [], properties: [] }),
} as unknown as RealEstateService;

const positions = {
  computeForUser: async () => ({
    summary: { unrealized: 0, realized: 0, total: 0 },
    positions: [],
  }),
} as unknown as PositionsService;

describe('what this reader spends, asked of every screen that answers it', () => {
  it('gives /profile the month the budget gives, not a third more', async () => {
    const db = await world();
    const expenses = await budgetExpenses(db);
    const built = await new ProfileService(db, valuation, realEstate).build(USER);

    // Twelve months holding one month of spending: the budget's own month, divided by
    // the twelve the average is taken over. Counting the transfer made it 151,67.
    expect(expenses).toBe(1320);
    expect(built.monthlyExpenses).toBe(Math.round((expenses / 12) * 100) / 100);
    expect(built.monthlyExpenses).toBe(110);
  });

  it('makes the months of emergency fund follow that figure', async () => {
    const db = await world();
    const expenses = await budgetExpenses(db);
    const { recommendations } = await new RecommendationsService(db, valuation, positions).build(
      USER,
      'fr',
    );

    const liquidity = recommendations.find((r) => r.id === 'liquidity');
    expect(liquidity).toBeDefined();

    // 20 000 € of cash against a month that costs 110 € is 181,8 months. Against the
    // 151,67 € the inflated average announced it was 131,9: the app told this reader
    // their reserve runs out fifty months before it does.
    const months = Math.round((CASH / (expenses / 12)) * 10) / 10;
    expect(months).toBe(181.8);
    expect(liquidity!.metric).toBe(`${months.toFixed(1).replace('.', ',')} mois`);
  });

  it('keeps the transfer out of the biggest expenses of /insights', async () => {
    const db = await world();
    const { cards } = await new InsightsService(db, valuation).build(USER, 'fr');

    const items = cards.find((c) => c.id === 'top-expense')?.items ?? [];
    // The rent, then the groceries, and no third line: counted, the transfer sits between
    // them. Spaces normalised because a French amount carries a narrow no-break one.
    const spaces = (s: string) => s.replace(/[\u202f\u00a0]/g, ' ');
    expect(items.map((i) => i.label)).toEqual(['Loyer', 'Courses']);
    expect(items.map((i) => spaces(i.value))).toEqual(['900,00 €', '420,00 €']);
  });

  it('keeps it out of the spending ring as well', async () => {
    const db = await world();
    const expenses = await budgetExpenses(db);
    const rows = await new CategoriesService(db).summary(USER);

    // Everything this reader spent is filed nowhere, so the ring is one slice, and it
    // has to weigh what the budget says the month weighed. It weighed 1 820 before.
    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe('Non catégorisé');
    expect(rows[0]!.total).toBe(expenses.toFixed(2));
    expect(rows[0]!.count).toBe(2);
  });
});

/**
 * A reader with less than a year of operations, spending 2 000 € a month and holding 6 000 €
 * of cash: three months of reserve, however long they have been reading their accounts.
 * Divided by twelve whatever the history, one month of it read as 36 months of reserve.
 */
describe('the average monthly spend over a history shorter than a year', () => {
  const DAY = new Date('2026-08-15T10:00:00.000Z');

  async function spending(months: number, now: Date): Promise<Db> {
    const { db, seed } = await emptyDatabase();
    await seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
    await seed('Account', [{ id: 'a1', userId: USER, type: 'checking', name: 'Courant' }]);
    await seed(
      'Transaction',
      Array.from({ length: months }, (_, i) =>
        operation({
          id: `t${i}`,
          accountId: 'a1',
          date: subMonths(now, i + 1),
          amount: '-2000',
          label: 'Loyer',
        }),
      ),
    );
    return db;
  }

  it.each([1, 3, 12])('is 2 000 € over %i month(s) of history', async (months) => {
    const db = await spending(months, DAY);
    const average = await averageMonthlyExpenses(db, USER, DAY);
    expect(average.toFixed(2)).toBe('2000.00');
  });

  it('is nothing under a month, where there is no month to average', async () => {
    const { db, seed } = await emptyDatabase();
    await seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
    await seed('Account', [{ id: 'a1', userId: USER, type: 'checking', name: 'Courant' }]);
    await seed('Transaction', [
      operation({
        id: 't0',
        accountId: 'a1',
        date: new Date('2026-08-01'),
        amount: '-2000',
        label: 'Loyer',
      }),
    ]);
    const average = await averageMonthlyExpenses(db, USER, DAY);
    expect(average.toFixed(2)).toBe('0.00');
  });

  it('tells a reader one month in that 6 000 € of cash is three months', async () => {
    const db = await spending(1, new Date());
    const { recommendations } = await new RecommendationsService(
      db,
      valuationOf(6_000),
      positions,
    ).build(USER, 'fr');
    expect(recommendations.find((r) => r.id === 'liquidity')?.metric).toBe('3,0 mois');
  });
});

/**
 * A transfer sent on 30 September and received on 1 October: two legs of one move, on
 * either side of a month boundary. Read month by month, each leg's other half is outside
 * the period, and September counted 500 € spent while October counted 500 € earned.
 */
describe('a transfer straddling the edge of the period', () => {
  async function straddling(): Promise<Db> {
    const { db, seed } = await emptyDatabase();
    await seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
    await seed('Account', [
      { id: 'a1', userId: USER, type: 'checking', name: 'Courant A' },
      { id: 'a2', userId: USER, type: 'checking', name: 'Courant B' },
    ]);
    const row = (id: string, accountId: string, date: string, amount: string, label: string) =>
      operation({ id, accountId, date: new Date(date), amount, label });
    await seed('Transaction', [
      row('t1', 'a1', '2026-09-01', '2600', 'Salaire'),
      row('t2', 'a1', '2026-09-30', '-500', 'VIR VERS COURANT B'),
      row('t3', 'a2', '2026-10-01', '500', 'VIR DE COURANT A'),
      row('t4', 'a2', '2026-10-05', '-900', 'Loyer'),
    ]);
    return db;
  }

  const month = (db: Db, start: string, end: string) =>
    new BudgetService(db).build(
      USER,
      { window: 'custom', start, end } as never,
      new Date('2026-11-10T10:00:00Z'),
      'fr',
    );

  it('counts neither leg on the budget cards of either month', async () => {
    const db = await straddling();
    const september = await month(db, '2026-09-01', '2026-09-30');
    const october = await month(db, '2026-10-01', '2026-10-31');
    expect([september.income, september.expenses]).toEqual(['2600.00', '0.00']);
    expect([october.income, october.expenses]).toEqual(['0.00', '900.00']);
  });

  it('draws no slice for it on the spending ring', async () => {
    const rows = await new CategoriesService(await straddling()).summary(
      USER,
      '2026-09-01',
      '2026-09-30',
    );
    expect(rows).toEqual([]);
  });
});
