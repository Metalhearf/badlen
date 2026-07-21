import { describe, it, expect } from 'vitest';
import {
  cleanRecurringLabel,
  computePeriod,
  normalizeIncomeSource,
  normalizeRecurringKey,
} from './budget.service';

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
