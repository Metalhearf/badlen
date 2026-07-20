import { describe, it, expect } from 'vitest';
import { parseCsv } from './csv-parser';

describe('parseCsv', () => {
  it('parses a Boursorama-style semicolon CSV with French amounts', () => {
    const csv = [
      'dateOp;label;amount',
      '15/07/2026;CARREFOUR PARIS;-42,90',
      '01/07/2026;VIREMENT SALAIRE;2 500,00',
    ].join('\n');
    const res = parseCsv(csv);
    expect(res.detected.delimiter).toBe(';');
    expect(res.transactions).toEqual([
      { date: '2026-07-15', amount: '-42.90', currency: 'EUR', label: 'CARREFOUR PARIS' },
      { date: '2026-07-01', amount: '2500.00', currency: 'EUR', label: 'VIREMENT SALAIRE' },
    ]);
  });

  it('parses ISO dates and comma-delimited files', () => {
    const csv = 'Date,Libellé,Montant\n2026-06-30,Netflix,-13.49';
    const res = parseCsv(csv);
    expect(res.transactions[0]).toMatchObject({
      date: '2026-06-30',
      amount: '-13.49',
      label: 'Netflix',
    });
  });

  it('skips malformed rows and counts them', () => {
    const csv = 'date;label;amount\n15/07/2026;OK;-10,00\ngarbage;row;xx';
    const res = parseCsv(csv);
    expect(res.transactions).toHaveLength(1);
    expect(res.skipped).toBe(1);
  });
});
