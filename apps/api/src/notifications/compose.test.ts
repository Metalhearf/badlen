import { describe, expect, it } from 'vitest';
import * as compose from './compose';

/* Amounts are off unless the reader switches them on: a third-party service and a locked
   screen read the message. */
const NO_FIGURE = /\d[\d\s.,]*€|€\s*\d/;

describe('a message with amounts off', () => {
  it('carries no euro figure, whichever event', () => {
    const notes = [
      compose.lowBalance({ first: '2026-08-05', balance: 123.45, threshold: 500 }, false, 'fr'),
      compose.priceChange({ label: 'Netflix', amount: '17.99', previous: '13.49' }, false, 'fr'),
      compose.bigExpense({ id: 't1', amount: '1250.00', label: 'Garage Martin' }, false, 'fr'),
      compose.monthSummary(
        { month: '2026-06', income: '3100.00', expenses: '1820.00', savingsRate: 41 },
        false,
        'fr',
      ),
    ];
    for (const n of notes) expect(`${n.title} ${n.body}`).not.toMatch(NO_FIGURE);
    expect(notes[2]!.body).toBe('Garage Martin');
  });

  it('says the same in English', () => {
    const n = compose.lowBalance(
      { first: '2026-08-05', balance: 123.45, threshold: 500 },
      false,
      'en',
    );
    expect(n.title).toBe('Checking account below your threshold on 5 August');
    expect(`${n.title} ${n.body}`).not.toMatch(NO_FIGURE);
  });
});

describe('a message with amounts on', () => {
  it('writes the figures as the app does', () => {
    const n = compose.priceChange(
      { label: 'Netflix', amount: '17.99', previous: '13.49' },
      true,
      'fr',
    );
    expect(n.body).toBe('17,99\u00a0€ au lieu de 13,49\u00a0€ à chaque prélèvement.');
    const low = compose.lowBalance(
      { first: '2026-08-05', balance: 123.45, threshold: 500 },
      true,
      'fr',
    );
    expect(low.title).toBe('Compte courant sous 500,00\u00a0€ le 5 août');
  });
});

describe('the bank access reminder', () => {
  it('counts the days, then says it ends today', () => {
    const soon = compose.bankExpiry(
      { id: 'Banque du Toucan', bank: 'Banque du Toucan', validUntil: '2027-05-18', daysLeft: 14 },
      'fr',
    );
    expect(soon.title).toBe('Accès à Banque du Toucan : fin dans 14 jours');
    const today = compose.bankExpiry(
      { id: 'Banque du Toucan', bank: 'Banque du Toucan', validUntil: '2027-05-18', daysLeft: 0 },
      'en',
    );
    expect(today.title).toBe('Banque du Toucan access: ends today');
    expect(today.key).not.toBe(soon.key);
  });
});
