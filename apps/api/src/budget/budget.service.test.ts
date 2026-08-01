import { describe, it, expect } from 'vitest';
import {
  BudgetService,
  cleanRecurringLabel,
  computePeriod,
  normalizeIncomeSource,
  normalizeRecurringKey,
} from './budget.service';
import { FakePrisma } from '../common/fake-prisma';

const NOW = new Date('2026-07-21T10:30:00.000Z');

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

describe('computePeriod', () => {
  it('derives the 3m window relative to now', () => {
    const p = computePeriod('3m', NOW);
    expect(ymd(p.start)).toBe('2026-04-21');
    expect(ymd(p.end)).toBe('2026-07-21');
  });

  it('derives the 1m window', () => {
    const p = computePeriod('1m', NOW);
    expect(ymd(p.start)).toBe('2026-06-21');
    expect(ymd(p.end)).toBe('2026-07-21');
  });

  it('derives the 1y window', () => {
    const p = computePeriod('1y', NOW);
    expect(ymd(p.start)).toBe('2025-07-21');
    expect(ymd(p.end)).toBe('2026-07-21');
  });

  it('snaps to whole calendar months when monthAligned', () => {
    const p = computePeriod('3m', NOW, { monthAligned: true });
    expect(ymd(p.start)).toBe('2026-04-01');
    expect(ymd(p.end)).toBe('2026-07-31');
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

describe('normalizeRecurringKey', () => {
  it('strips type prefixes, dates and card numbers to a stable merchant key', () => {
    const a = normalizeRecurringKey('CARTE 12/03/26 NAVIGO ANNUEL');
    const b = normalizeRecurringKey('CARTE 14/04/26 NAVIGO ANNUEL');
    expect(a).toBe('NAVIGO ANNUEL');
    expect(a).toBe(b);
  });

  it('drops card markers like CB*1234', () => {
    expect(normalizeRecurringKey('PRLV CB*4321 SPOTIFY AB')).toBe('SPOTIFY AB');
  });

  it('gives a clean human label', () => {
    expect(cleanRecurringLabel(normalizeRecurringKey('PRLV NETFLIX 08/26'))).toBe('Netflix');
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
 * page invents. Only the second kind can be translated, and only the second kind
 * used to be French for everyone.
 */
describe('the buckets the budget invents', () => {
  const build = async (locale: 'fr' | 'en') => {
    const db = new FakePrisma();
    db.seed('user', [{ id: 'u1' }]);
    db.seed('account', [
      { id: 'a1', userId: 'u1', type: 'checking', name: 'Compte', institution: null },
    ]);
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
    db.seed('transaction', rows);
    const service = new BudgetService(db.client() as never);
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
    const [fr, en] = await Promise.all([build('fr'), build('en')]);
    expect(en.income).toBe(fr.income);
    expect(en.expenses).toBe(fr.expenses);
    expect(en.available).toBe(fr.available);
    expect(en.sankey.links).toEqual(fr.sankey.links);
  });
});
