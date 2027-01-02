import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { transactionSearchText } from '@badlen/shared';
import {
  averagingWindow,
  budgetFlow,
  computePeriod,
  monthsBetween,
  normalizeIncomeSource,
} from './budget-math';
import { BudgetService } from './budget.service';
import { emptyDatabase } from '../common/test-db';

const NOW = new Date('2026-07-21T10:30:00.000Z');

/** The reader `u1`, their current accounts and the operations a case states. */
async function budgetOf(
  accounts: { id: string; name: string }[],
  operations: {
    id: string;
    accountId: string;
    date: Date;
    amount: string;
    label: string;
    categoryId?: string | null;
  }[],
  preferences?: Record<string, unknown>,
): Promise<BudgetService> {
  const { db, seed } = await emptyDatabase();
  await seed('User', [
    { id: 'u1', email: 'a@example.test', username: 'a', passwordHash: 'x', preferences },
  ]);
  await seed(
    'Account',
    accounts.map((a) => ({ ...a, userId: 'u1', type: 'checking' })),
  );
  await seed(
    'Transaction',
    operations.map((t) => ({ ...t, searchText: transactionSearchText(t.label), dedupHash: t.id })),
  );
  return new BudgetService(db);
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

describe('computePeriod', () => {
  it('derives the 3m window relative to now', () => {
    const p = computePeriod('3m', NOW);
    expect(ymd(p.start)).toBe('2026-04-22');
    expect(ymd(p.end)).toBe('2026-07-21');
  });

  it('derives the 1m window', () => {
    const p = computePeriod('1m', NOW);
    expect(ymd(p.start)).toBe('2026-06-22');
    expect(ymd(p.end)).toBe('2026-07-21');
  });

  it('derives the 1y window', () => {
    const p = computePeriod('1y', NOW);
    expect(ymd(p.start)).toBe('2025-07-22');
    expect(ymd(p.end)).toBe('2026-07-21');
  });

  /* From the audit of the screens: "1 mois" aligned on 28 December ran 1 November to 31
     December, which is two months and ends in the future. */
  it('covers N calendar months ending with the current one when monthAligned', () => {
    const p = computePeriod('3m', NOW, { monthAligned: true });
    expect(ymd(p.start)).toBe('2026-05-01');
    expect(ymd(p.end)).toBe('2026-07-21');
    const one = computePeriod('1m', NOW, { monthAligned: true });
    expect(ymd(one.start)).toBe('2026-07-01');
    expect(ymd(one.end)).toBe('2026-07-21');
  });

  it('uses explicit bounds for custom', () => {
    const p = computePeriod('custom', NOW, { start: '2025-01-01', end: '2025-03-15' });
    expect(ymd(p.start)).toBe('2025-01-01');
    expect(ymd(p.end)).toBe('2025-03-15');
  });

  it('custom with monthAligned snaps to the enclosing months', () => {
    const p = computePeriod('custom', NOW, {
      start: '2025-01-10',
      end: '2025-03-15',
      monthAligned: true,
    });
    expect(ymd(p.start)).toBe('2025-01-01');
    expect(ymd(p.end)).toBe('2025-03-31');
  });

  it('produces inclusive day bounds (start at 00:00, end at 23:59)', () => {
    const p = computePeriod('1m', NOW);
    expect(p.start.getUTCHours()).toBe(0);
    expect(p.end.getUTCHours()).toBe(23);
    expect(p.end.getUTCMinutes()).toBe(59);
  });
});

/**
 * The divisor behind the per-month reading. It is the one number on that block a
 * reader cannot check against anything else on the page, so it is stated on screen
 * and pinned here.
 */
describe('monthsBetween', () => {
  it('counts whole calendar months exactly', () => {
    const m = monthsBetween(new Date('2026-04-01T00:00:00.000Z'), new Date('2026-07-01T00:00:00Z'));
    expect(m.toFixed(2)).toBe('3.00');
  });

  it('counts a period that starts mid-month as months plus a fraction of one', () => {
    // 12 January to 30 April inclusive: three whole months to 12 April, then 19 of
    // the 30 days that separate 12 April from 12 May.
    const m = monthsBetween(new Date('2026-01-12T00:00:00.000Z'), new Date('2026-05-01T00:00:00Z'));
    expect(m.toFixed(4)).toBe('3.6333');
  });

  it('does not walk a period starting on the 31st into the following month', () => {
    // 31 January plus one month lands on 3 March, but plus two months is 31 March:
    // each step is measured from the start, never chained onto the step before.
    const m = monthsBetween(new Date('2026-01-31T00:00:00.000Z'), new Date('2026-03-31T00:00:00Z'));
    expect(m.toFixed(2)).toBe('2.00');
  });

  it('is nothing at all when the period ends before it starts', () => {
    const m = monthsBetween(new Date('2026-05-01T00:00:00.000Z'), new Date('2026-04-01T00:00:00Z'));
    expect(m.toFixed(2)).toBe('0.00');
  });
});

describe('averagingWindow', () => {
  it('says nothing on the one-month window', () => {
    expect(averagingWindow(computePeriod('1m', NOW), NOW)).toBeNull();
  });

  it('says nothing on a single calendar month asked for by hand', () => {
    const p = computePeriod('custom', NOW, { start: '2026-05-01', end: '2026-05-31' });
    expect(averagingWindow(p, NOW)).toBeNull();
  });

  it('stops the divisor at today when a custom period runs to the end of the current month', () => {
    // A custom range snapped to months ends on 31 July, but only 21 days of it have
    // happened. Dividing by four months would read every average low by the ten days
    // still to come; the month in progress counts for the days it has run.
    const p = computePeriod('custom', NOW, {
      start: '2026-04-10',
      end: '2026-07-05',
      monthAligned: true,
    });
    const w = averagingWindow(p, NOW);
    expect(w?.months.toFixed(4)).toBe('3.6774'); // 3 whole months + 21/31 of July
    expect(ymd(w!.end)).toBe('2026-07-21');
  });

  it('measures a period that ended in the past from its own end', () => {
    const p = computePeriod('custom', NOW, { start: '2026-01-01', end: '2026-04-30' });
    const w = averagingWindow(p, NOW);
    expect(w?.months.toFixed(2)).toBe('4.00');
    expect(ymd(w!.end)).toBe('2026-04-30');
    expect(ymd(w!.lastMonthStart)).toBe('2026-04-01');
  });

  it('compares a period ending on 28 February against February alone', () => {
    const p = computePeriod('custom', NOW, { start: '2025-12-01', end: '2026-02-28' });
    expect(ymd(averagingWindow(p, NOW)!.lastMonthStart)).toBe('2026-02-01');
  });

  it('compares against the last month of the period', () => {
    const w = averagingWindow(computePeriod('3m', NOW), NOW);
    expect(ymd(w!.lastMonthStart)).toBe('2026-06-22');
  });
});

describe('the income breakdown', () => {
  it('folds a label naming nobody into the one "Autres" row', () => {
    const income = (label: string, amount: string) =>
      ({ amount: new Decimal(amount), date: NOW, label, top: null }) as never;
    const named = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'].map((who, i) =>
      income(`VIR ${who}LPHA`, String(1000 - i)),
    );
    const flow = budgetFlow(
      [...named, income('VIR 123456', '995')],
      computePeriod('3m', NOW),
      NOW,
      'fr',
    );
    const others = flow.incomeBySource.filter((r) => r.label === 'Autres');
    // The nameless transfer (995), big enough for the top eight, and the ninth name (992).
    expect(others).toEqual([{ label: 'Autres', amount: '1987.00' }]);
    expect(flow.incomeBySource).toHaveLength(9);
  });
});

describe('income and refunds', () => {
  const row = (
    amount: string,
    label: string,
    top: { id: string; name: string; seedKey: string | null } | null,
    leafSeedKey: string | null = null,
  ) => ({ amount: new Decimal(amount), date: NOW, label, top, leafSeedKey }) as never;
  const health = { id: 'c-health', name: 'Santé', seedKey: 'sante' };
  const refunds = { id: 'c-ref', name: 'Remboursements', seedKey: 'remboursements' };

  /* From the audit of the screens: sources were the first words of the label, so filing an
     inflow under another category changed nothing on the page. */
  it('groups inflows by the category they are filed under, the label only when unfiled', () => {
    const flow = budgetFlow(
      [
        row('1000', 'VIR SOCIETE ALPHA', { id: 'c-rev', name: 'Revenus', seedKey: 'revenus' }),
        row('500', 'VIR SOCIETE BETA', { id: 'c-rev', name: 'Revenus', seedKey: 'revenus' }),
        row('200', 'VIR JEAN DUPONT', null),
      ],
      computePeriod('3m', NOW),
      NOW,
      'fr',
    );
    expect(flow.incomeBySource).toEqual([
      { label: 'Revenus', amount: '1500.00' },
      { label: 'Jean Dupont', amount: '200.00' },
    ]);
  });

  /* A 964 € dental refund was counted as income while Santé stayed gross. */
  it('takes a health refund off Santé instead of adding it to the income', () => {
    const flow = budgetFlow(
      [
        row('3000', 'VIR SALAIRE ACME', null),
        row('-1200', 'CLINIQUE', health),
        row('964.20', 'REMBOURSEMENT SOINS', refunds, 'remboursements/remboursement-de-sante'),
      ],
      computePeriod('3m', NOW),
      NOW,
      'fr',
    );
    expect(flow.income).toBe('3000.00');
    expect(flow.expenses).toBe('235.80');
    expect(flow.expensesByCategory.map((c) => [c.category, c.amount])).toEqual([
      ['Santé', '235.80'],
    ]);
  });

  it('keeps what a refund paid back beyond the spending as income, under its category', () => {
    const flow = budgetFlow(
      [
        row('-100', 'CLINIQUE', health),
        row('150', 'REMBOURSEMENT SOINS', refunds, 'remboursements/remboursement-de-sante'),
      ],
      computePeriod('3m', NOW),
      NOW,
      'fr',
    );
    expect(flow.expenses).toBe('0.00');
    expect(flow.income).toBe('50.00');
    expect(flow.incomeBySource).toEqual([{ label: 'Remboursements', amount: '50.00' }]);
  });
});

describe('the expense breakdown', () => {
  it('names the category each row and node stands for, so a screen colours it by that', () => {
    const spend = (amount: string, top: { id: string; name: string; seedKey: string | null }) =>
      ({ amount: new Decimal(amount), date: NOW, label: 'CB', top }) as never;
    const flow = budgetFlow(
      [
        spend('-900', { id: 'c-home', name: 'Logement', seedKey: 'logement' }),
        spend('-40', { id: 'c-mine', name: 'Cave à vin', seedKey: null }),
      ],
      computePeriod('3m', NOW),
      NOW,
      'fr',
    );
    expect(flow.expensesByCategory).toEqual([
      {
        category: 'Logement',
        categoryId: 'c-home',
        seedKey: 'logement',
        amount: '900.00',
        children: [],
      },
      {
        category: 'Cave à vin',
        categoryId: 'c-mine',
        seedKey: null,
        amount: '40.00',
        children: [],
      },
    ]);
    expect(flow.sankey.nodes.filter((n) => n.kind === 'expense')).toEqual([
      { name: 'Logement', kind: 'expense', categoryId: 'c-home', seedKey: 'logement' },
      { name: 'Cave à vin', kind: 'expense', categoryId: 'c-mine', seedKey: null },
    ]);
  });
});

describe('the sub-categories of an expense row', () => {
  const home = { id: 'c-home', name: 'Logement', seedKey: 'logement' };

  it('lists where the money went inside a category, largest first, with the rest left on the parent', () => {
    const spend = (amount: string, leaf?: { id: string; name: string }) =>
      ({ amount: new Decimal(amount), date: NOW, label: 'CB', top: home, leaf }) as never;
    const flow = budgetFlow(
      [
        spend('-600'),
        spend('-120', { id: 'c-rent', name: 'Loyer' }),
        spend('-180', { id: 'c-power', name: 'Électricité' }),
        spend('-80', { id: 'c-power', name: 'Électricité' }),
      ],
      computePeriod('3m', NOW),
      NOW,
      'fr',
    );
    expect(flow.expensesByCategory[0]).toMatchObject({
      amount: '980.00',
      children: [
        { category: 'Électricité', categoryId: 'c-power', amount: '260.00' },
        { category: 'Loyer', categoryId: 'c-rent', amount: '120.00' },
      ],
    });
  });
});

describe('normalizeIncomeSource', () => {
  it('labels salary inflows as Salaire', () => {
    expect(normalizeIncomeSource('VIR SEPA RECU SALAIRE ACME CORP')).toBe('Salaire');
  });

  it('extracts the counterparty from a transfer', () => {
    expect(normalizeIncomeSource('VIR RECU 21/07/26 JEAN DUPONT REMBOURSEMENT')).toBe(
      'Jean Dupont Remboursement',
    );
  });

  it('falls back to Autres when nothing meaningful remains', () => {
    expect(normalizeIncomeSource('VIR 12/03/26')).toBe('Autres');
  });
});

/**
 * The budget page mixes two kinds of label: the categories and counterparties the
 * reader named, which stay in whatever language they wrote, and five buckets the
 * page invents. Only the second kind can be translated, and only the second kind is.
 */
describe('the buckets the budget invents', () => {
  const build = async (locale: 'fr' | 'en') => {
    // No category on any row, so everything lands in the catch-all; one salary
    // inflow; ten other counterparties so the tail folds into the "other" bucket.
    // Their names carry no digit: a token with one in it reads as a reference
    // number and gets stripped, which would fold them all into the tail.
    const rows = [
      {
        id: 't0',
        accountId: 'a1',
        date: new Date('2026-07-01'),
        amount: '2500',
        label: 'VIR SALAIRE ACME',
        categoryId: null,
      },
      {
        id: 'tx',
        accountId: 'a1',
        date: new Date('2026-07-02'),
        amount: '-40',
        label: 'CB BOULANGERIE',
        categoryId: null,
      },
    ];
    const clients = [
      'Alpha',
      'Bravo',
      'Charlie',
      'Delta',
      'Echo',
      'Foxtrot',
      'Golf',
      'Hotel',
      'India',
      'Juliett',
    ];
    clients.forEach((client, i) => {
      rows.push({
        id: `t${i + 1}`,
        accountId: 'a1',
        date: new Date('2026-07-05'),
        amount: `${100 - i}`,
        label: `VIR RECU ${client.toUpperCase()}`,
        categoryId: null,
      });
    });
    const service = await budgetOf([{ id: 'a1', name: 'Compte' }], rows);
    return service.build('u1', { window: '3m' } as never, NOW, locale);
  };

  it('names them in French for a French reader', async () => {
    const r = await build('fr');
    expect(r.expensesByCategory.map((c) => c.category)).toContain('Non catégorisé');
    expect(r.incomeBySource.map((s) => s.label)).toContain('Salaire');
    expect(r.incomeBySource.map((s) => s.label)).toContain('Autres');
    expect(r.sankey.nodes.map((n) => n.name)).toEqual(
      expect.arrayContaining(['Budget', 'Disponible']),
    );
  });

  it('names them in English for an English reader', async () => {
    const r = await build('en');
    expect(r.expensesByCategory.map((c) => c.category)).toContain('Uncategorized');
    expect(r.incomeBySource.map((s) => s.label)).toContain('Salary');
    expect(r.incomeBySource.map((s) => s.label)).toContain('Other');
    expect(r.sankey.nodes.map((n) => n.name)).toEqual(
      expect.arrayContaining(['Budget', 'Available']),
    );
    // A counterparty the reader's bank named is data, not vocabulary: untouched.
    expect(r.incomeBySource.map((s) => s.label)).toContain('Alpha');
  });

  it('leaves the amounts alone whichever language answers', async () => {
    // One after the other: each build starts from an emptied database.
    const fr = await build('fr');
    const en = await build('en');
    expect(en.income).toBe(fr.income);
    expect(en.expenses).toBe(fr.expenses);
    expect(en.available).toBe(fr.available);
    expect(en.sankey.links).toEqual(fr.sankey.links);
  });
});

/**
 * A total over three months does not say whether the reader is living above or
 * below their means, because it is compared to nothing. The same total read per
 * month is comparable to the month they have just lived, and the whole value of the
 * block is in that comparison, so the arithmetic behind it is pinned here: what it
 * divides by, what it refuses to divide, and that it never touches a float.
 */
describe('the per-month reading of a long period', () => {
  const build = async (
    query: Record<string, string>,
    rows: { date: string; amount: string; label?: string }[],
    now = NOW,
  ) => {
    const service = await budgetOf(
      [{ id: 'a1', name: 'Compte' }],
      rows.map((r, i) => ({
        id: `t${i}`,
        accountId: 'a1',
        date: new Date(r.date),
        amount: r.amount,
        label: r.label ?? 'CB DIVERS',
      })),
    );
    return service.build('u1', query as never, now, 'fr');
  };

  it('refuses a period that ends before it starts, as the operations list does', async () => {
    await expect(
      build({ window: 'custom', start: '2026-08-01', end: '2026-07-01' }, []),
    ).rejects.toThrow(BadRequestException);
  });

  it('counts one salary on payday, not the one a month and a day back as well', async () => {
    const rows = [
      { date: '2026-07-05', amount: '-1000', label: 'LOYER' },
      { date: '2026-07-15', amount: '3000', label: 'SALAIRE' },
      { date: '2026-08-05', amount: '-1000', label: 'LOYER' },
      { date: '2026-08-15', amount: '3000', label: 'SALAIRE' },
    ];
    const payday = await build({ window: '1m' }, rows, new Date('2026-08-15T10:00:00Z'));
    expect(payday.period.start).toBe('2026-07-16');
    expect(payday.income).toBe('3000.00');
    expect(payday.savingsRate).toBe(67);
    const rentDay = await build({ window: '1m' }, rows, new Date('2026-08-05T10:00:00Z'));
    expect(rentDay.expenses).toBe('1000.00');
  });

  it('says nothing on the one-month window, where a month over a month is the total', async () => {
    const r = await build({ window: '1m' }, [{ date: '2026-07-02', amount: '-40' }]);
    expect(r.expenses).toBe('40.00');
    expect(r.averaging).toBeNull();
  });

  it('divides by the real length of a period that starts mid-month', async () => {
    // 12 January to 30 April is 3.6333 months, not three and not four. 3633.33 over
    // it is 1000.00 a month; over three months it would read 1211.11, and over four
    // 908.33, and both of those are the same defect in opposite directions.
    const r = await build({ window: 'custom', start: '2026-01-12', end: '2026-04-30' }, [
      { date: '2026-01-20', amount: '-3633.33' },
    ]);
    expect(r.averaging?.months).toBe('3.63');
    expect(r.averaging?.expenses?.perMonth).toBe('1000.00');
  });

  it('counts the month in progress for the days it has run, not the whole month', async () => {
    // The switch covers May, June and the 21 days of July so far: 2.6774 months, so
    // 2677.42 reads as 1000.00 a month where three whole months would read 892.47.
    const r = await build({ window: '3m', monthAligned: 'true' }, [
      { date: '2026-05-10', amount: '-2677.42' },
    ]);
    expect(r.period.end).toBe('2026-07-21');
    expect(r.averaging?.months).toBe('2.68');
    expect(r.averaging?.expenses?.perMonth).toBe('1000.00');
  });

  it('stays silent on a period nothing happened in', async () => {
    const r = await build({ window: '1y' }, []);
    expect(r.income).toBe('0.00');
    expect(r.averaging).toBeNull();
  });

  it('stays silent on the side that never moved, and speaks on the other', async () => {
    const r = await build({ window: '3m' }, [{ date: '2026-05-10', amount: '-300' }]);
    expect(r.averaging?.income).toBeNull();
    expect(r.averaging?.expenses).not.toBeNull();
  });

  it('divides in Decimal, so the cent lands where the arithmetic puts it', async () => {
    // 82.10 over four months is 20.525, which rounds to 20.53. A float cannot hold
    // 82.10: it holds 82.09999999999999, whose quarter is 20.52499999999999 and
    // rounds the other way. The two answers differ by a cent, and that cent is the
    // whole reason amounts never leave Decimal on this path.
    const r = await build({ window: 'custom', start: '2026-01-01', end: '2026-04-30' }, [
      { date: '2026-01-05', amount: '82.10' },
    ]);
    expect(r.averaging?.months).toBe('4.00');
    expect(r.averaging?.income?.perMonth).toBe('20.53');
    expect((82.1 / 4).toFixed(2)).toBe('20.52');
  });

  it('measures the gap against the last month of the period, signed both ways', async () => {
    // 900 in the last month of the period and 300 a month earlier: 1200 over three
    // months is 400.00 a month, which is 500.00 below the 900 that last month carried.
    // The reader is looking at a month that ran heavy, and the sign says so without
    // any arithmetic on their part.
    const r = await build({ window: '3m' }, [
      { date: '2026-05-10', amount: '-300' },
      { date: '2026-06-25', amount: '-900' },
    ]);
    expect(r.averaging?.months).toBe('3.00');
    expect(r.averaging?.expenses?.perMonth).toBe('400.00');
    expect(r.averaging?.expenses?.delta).toBe('-500.00');
  });
});

/**
 * The cards and the trend chart sit one under the other on `/budget`, and they are two
 * readings of one question: what did this reader earn and spend in this month, on these
 * accounts. Nothing stops them answering it differently.
 *
 * A chart applying one of the two exclusions and ignoring the account selector counts a
 * transfer between the reader's own two current accounts twice: once as income on the
 * receiving side, once as spending on the sending side. On the sequence below, two
 * current accounts and one €500 transfer the reader's bank labelled "Virement", that
 * reads 2 600 / 1 320 / 49 % on the cards and 3 100 / 1 820 / 41 % on the chart: eight
 * points apart on the one figure a reader looks at to judge themselves.
 *
 * So what is pinned here is not that an exclusion function gets called, which says
 * nothing about what is on screen, but that the two blocks announce the same three
 * numbers, on the same month, with and without an account selected.
 */
describe('the cards and the trend chart, on one month', () => {
  const JUNE = '2026-06';

  /** Two current accounts, a salary, two charges, and one transfer between them. */
  const reader = () =>
    budgetOf(
      [
        { id: 'a1', name: 'Courant A' },
        { id: 'a2', name: 'Courant B' },
      ],
      [
        {
          id: 't1',
          accountId: 'a1',
          date: new Date('2026-06-02'),
          amount: '2600',
          label: 'Salaire',
          categoryId: null,
        },
        {
          id: 't2',
          accountId: 'a1',
          date: new Date('2026-06-12'),
          amount: '-420',
          label: 'Courses',
          categoryId: null,
        },
        {
          id: 't3',
          accountId: 'a2',
          date: new Date('2026-06-05'),
          amount: '-900',
          label: 'Loyer',
          categoryId: null,
        },
        // The two legs of one transfer, filed under no category, labelled the way a
        // French bank labels one.
        {
          id: 't4',
          accountId: 'a1',
          date: new Date('2026-06-10'),
          amount: '-500',
          label: 'Virement vers Courant B',
          categoryId: null,
        },
        {
          id: 't5',
          accountId: 'a2',
          date: new Date('2026-06-10'),
          amount: '500',
          label: 'Virement depuis Courant A',
          categoryId: null,
        },
      ],
    );

  /** The cards over exactly one calendar month, which is the shape the page offers. */
  const cards = (service: BudgetService, accountId?: string) =>
    service.build(
      'u1',
      {
        window: 'custom',
        start: `${JUNE}-01`,
        end: `${JUNE}-28`,
        monthAligned: 'true',
        accountId,
      } as never,
      NOW,
      'fr',
    );

  const chart = async (service: BudgetService, accountId?: string) => {
    const points = await service.series('u1', 6, NOW, accountId);
    const point = points.find((p) => p.month === JUNE);
    expect(point).toBeDefined();
    return point!;
  };

  it('counts the transfer between the reader’s own accounts once on neither side', async () => {
    const service = await reader();
    const [built, point] = await Promise.all([cards(service), chart(service)]);

    // The salary and the two charges, and nothing of the €500 that only moved.
    expect(built.income).toBe('2600.00');
    expect(built.expenses).toBe('1320.00');
    expect(built.savingsRate).toBe(49);

    expect(point.income).toBe(2600);
    expect(point.expenses).toBe(1320);
    expect(point.savingsRate).toBe(49);

    expect(point.income).toBe(Number(built.income));
    expect(point.expenses).toBe(Number(built.expenses));
    expect(point.savingsRate).toBe(built.savingsRate);
  });

  it('rounds a savings rate on a half the same way on both sides', async () => {
    const service = await budgetOf(
      [{ id: 'a1', name: 'Courant' }],
      [
        {
          id: 'in',
          accountId: 'a1',
          date: new Date('2026-06-02'),
          amount: '1000',
          label: 'Salaire',
          categoryId: null,
        },
        {
          id: 'out',
          accountId: 'a1',
          date: new Date('2026-06-12'),
          amount: '-855',
          label: 'Loyer',
          categoryId: null,
        },
      ],
    );
    const [built, point] = await Promise.all([cards(service), chart(service)]);

    // 145 / 1000 is 14.5 % exactly; in doubles it is 14.499999999999998.
    expect(built.savingsRate).toBe(15);
    expect(point.savingsRate).toBe(built.savingsRate);
  });

  it('narrows to the selected account on both sides of the screen', async () => {
    const service = await reader();
    const [built, point] = await Promise.all([cards(service, 'a2'), chart(service, 'a2')]);

    // Courant B holds the rent and the receiving leg of the transfer. The leg is not
    // income, so this account earned nothing at all in June.
    expect(built.income).toBe('0.00');
    expect(built.expenses).toBe('900.00');
    expect(built.savingsRate).toBe(0);

    expect(point.income).toBe(0);
    expect(point.expenses).toBe(900);
    expect(point.savingsRate).toBe(0);

    expect(point.income).toBe(Number(built.income));
    expect(point.expenses).toBe(Number(built.expenses));
    expect(point.savingsRate).toBe(built.savingsRate);
  });

  it('falls back to every account when the selection names one that is not the reader’s', async () => {
    const service = await reader();
    const [built, point] = await Promise.all([
      cards(service, 'somebody-elses-account'),
      chart(service, 'somebody-elses-account'),
    ]);
    expect(built.accountId).toBeNull();
    expect(point.income).toBe(2600);
    expect(point.expenses).toBe(1320);
  });
});

/**
 * The trend chart asks for 24 months and must get 24 of them, whatever day it is
 * asked on. It builds its buckets by stepping back from `now` one month at a time,
 * so an unclamped step, 31 January minus one month landing on 3 March, used to
 * fall back into a month already taken, collapse two keys into one, and silently
 * drop every operation of the month that then had no bucket. Seven months of twelve
 * lost ten of their 24 buckets on their last day. The same step sets the lower bound
 * of the query, so those operations were not even read.
 */
describe('the trend chart on a day that used to overflow', () => {
  /** The 24 month keys ending on `now`'s month, counted on the calendar. */
  function expectedMonths(now: Date, months = 24): string[] {
    const keys: string[] = [];
    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      keys.push(d.toISOString().slice(0, 7));
    }
    return keys;
  }

  /** One current account, with a salary on the first day of the oldest month asked for. */
  const reader = (oldestMonth: string) =>
    budgetOf(
      [{ id: 'a1', name: 'Courant' }],
      [
        {
          id: 't1',
          accountId: 'a1',
          date: new Date(`${oldestMonth}-01T00:00:00.000Z`),
          amount: '2600',
          label: 'Salaire',
        },
      ],
    );

  const days = [
    ['a 31st of a 31-day month', '2026-03-31T10:30:00.000Z'],
    ['a 29th', '2026-03-29T10:30:00.000Z'],
    ['a 30th', '2026-03-30T10:30:00.000Z'],
    ['the last day of February', '2026-02-28T10:30:00.000Z'],
    ['a 29 February', '2028-02-29T10:30:00.000Z'],
    ['a 31 January', '2026-01-31T10:30:00.000Z'],
    ['a 31 August', '2026-08-31T10:30:00.000Z'],
  ] as const;

  for (const [name, iso] of days) {
    it(`draws its 24 buckets on ${name}`, async () => {
      const now = new Date(iso);
      const months = expectedMonths(now);
      const rows = await (await reader(months[0])).series('u1', 24, now);
      expect(rows.map((r) => r.month)).toEqual(months);
    });

    it(`reads back as far as its oldest bucket on ${name}`, async () => {
      const now = new Date(iso);
      const months = expectedMonths(now);
      const rows = await (await reader(months[0])).series('u1', 24, now);
      // The operation sits on the first day of the 24th month back: it is in the
      // chart only if the query's lower bound reached it and its bucket exists.
      expect(rows[0]).toMatchObject({ month: months[0], income: 2600 });
    });
  }
});

describe('a recurring expense the reader dismissed', () => {
  it('is marked, and the whole stored list comes back to change it from', async () => {
    const service = await budgetOf(
      [{ id: 'a1', name: 'Courant' }],
      ['2026-05-05', '2026-06-05', '2026-07-05'].map((day, i) => ({
        id: `t${i}`,
        accountId: 'a1',
        date: new Date(`${day}T00:00:00.000Z`),
        amount: '-35',
        label: 'PRLV SALLE DE SPORT',
      })),
      { dismissedRecurring: ['Salle de sport', 'Ailleurs'] },
    );
    const out = await service.build('u1', {}, new Date('2026-07-20T12:00:00.000Z'));
    expect(out.recurring).toEqual([
      expect.objectContaining({ label: 'Salle de sport', dismissed: true }),
    ]);
    expect(out.dismissedRecurring).toEqual(['Salle de sport', 'Ailleurs']);
  });
});

describe('the upcoming operations behind the balance projection', () => {
  const op = (id: string, day: string, amount: string, label: string) => ({
    id,
    accountId: 'a1',
    date: new Date(`${day}T00:00:00.000Z`),
    amount,
    label,
  });
  const monthly = (prefix: string, amount: string, label: string) =>
    ['2026-05-05', '2026-06-05', '2026-07-05'].map((day, i) =>
      op(`${prefix}${i}`, day, amount, label),
    );

  it('dates the next charge a cycle after the last one, signed, and keeps what is due soon', async () => {
    const service = await budgetOf(
      [{ id: 'a1', name: 'Courant' }],
      [...monthly('g', '-35', 'PRLV SALLE DE SPORT'), ...monthly('s', '2000', 'VIR SALAIRE ACME')],
    );
    const out = await service.build('u1', {}, new Date('2026-07-20T12:00:00.000Z'));
    expect(out.upcoming.slice(0, 2)).toEqual([
      { date: '2026-08-05', label: 'Salle de sport', amount: '-35.00', cycle: 1 },
      { date: '2026-08-05', label: expect.any(String), amount: '2000.00', cycle: 1 },
    ]);
    expect(out.upcoming.every((u) => u.date <= '2026-10-18')).toBe(true);
  });

  it('spreads the spending no series covers over 90 days, and leaves series out of it', async () => {
    const service = await budgetOf(
      [{ id: 'a1', name: 'Courant' }],
      [
        ...monthly('g', '-35', 'PRLV SALLE DE SPORT'),
        op('c1', '2026-07-10', '-90', 'CB BOULANGERIE'),
      ],
    );
    const out = await service.build('u1', {}, new Date('2026-07-20T12:00:00.000Z'));
    expect(out.dailyVariable).toBe('1.00');
  });

  it('drops a series the reader dismissed', async () => {
    const service = await budgetOf(
      [{ id: 'a1', name: 'Courant' }],
      monthly('g', '-35', 'PRLV SALLE DE SPORT'),
      { dismissedRecurring: ['Salle de sport'] },
    );
    const out = await service.build('u1', {}, new Date('2026-07-20T12:00:00.000Z'));
    expect(out.upcoming).toEqual([]);
  });

  it('dates each contract of one creditor, as the recurring card lists them', async () => {
    const line = (prefix: string, day: number, amount: string, number: string) =>
      ['2026-05', '2026-06', '2026-07'].map((month, i) =>
        op(`${prefix}${i}`, `${month}-0${day}`, amount, `PRLV SEPA ORANGE ${number}`),
      );
    const service = await budgetOf(
      [{ id: 'a1', name: 'Courant' }],
      [...line('p', 5, '-19.99', '0612345678'), ...line('q', 8, '-34.99', '0698765432')],
    );
    const out = await service.build('u1', {}, new Date('2026-07-20T12:00:00.000Z'));
    expect(out.recurring.map((r) => r.label).sort()).toEqual(['Orange … 5432', 'Orange … 5678']);
    expect(out.upcoming.slice(0, 2)).toEqual([
      { date: '2026-08-05', label: 'Orange … 5678', amount: '-19.99', cycle: 1 },
      { date: '2026-08-08', label: 'Orange … 5432', amount: '-34.99', cycle: 1 },
    ]);
    expect(out.dailyVariable).toBe('0.00');
  });

  it('leaves out a transfer between two accounts of the scope, not one leaving it', async () => {
    const move = (id: string, day: string, amount: string) => [
      op(`${id}-out`, day, `-${amount}`, 'VIR SEPA VERS COMPTE JOINT'),
      { ...op(`${id}-in`, day, amount, 'VIR SEPA DE M DUPONT'), accountId: 'a2' },
    ];
    const service = await budgetOf(
      [
        { id: 'a1', name: 'Perso' },
        { id: 'a2', name: 'Joint' },
      ],
      [
        ...move('m1', '2026-05-14', '300'),
        ...move('m2', '2026-06-03', '450'),
        ...move('m3', '2026-06-27', '700'),
        { ...op('c1', '2026-07-10', '-90', 'CB SUPERMARCHE'), accountId: 'a2' },
      ],
    );
    const now = new Date('2026-07-20T12:00:00.000Z');
    expect((await service.build('u1', {}, now)).dailyVariable).toBe('1.00');
    // Seen from Perso alone, the same 1 450 € leave the scope.
    expect((await service.build('u1', { accountId: 'a1' }, now)).dailyVariable).toBe('16.11');
  });
});
