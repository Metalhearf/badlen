import { describe, it, expect } from 'vitest';
import { Decimal } from 'decimal.js';
import {
  cleanRecurringLabel,
  detectRecurring,
  normalizeRecurringKey,
  type RecurringCharge,
} from './recurring';

/**
 * Both halves of the detector are pinned here, and the second half is the one that
 * matters: a card that invents a subscription costs more than a card that misses one,
 * so every shape the merchant data really takes and must NOT be reported has a test of
 * its own. The refusals are deliberate, not accidents of the thresholds, and a change
 * that starts reporting supermarkets has to come and delete one of them on purpose.
 */

/** The last day the lookback covers, in every case below. */
const END = new Date(Date.UTC(2026, 7, 17, 23, 59, 59, 999));

/**
 * `count` charges on the same day of month, the most recent `skip` months back.
 *
 * `amount` may be a single figure or one per charge, most recent first, which is how a
 * price rise is written. Dates past `END` are dropped the way the query drops them.
 */
function monthly(
  label: string,
  day: number,
  amount: number | number[],
  count: number,
  { skip = 0, everyMonths = 1 } = {},
): RecurringCharge[] {
  const out: RecurringCharge[] = [];
  for (let i = 0; i < count; i++) {
    const date = new Date(Date.UTC(2026, 7 - (skip + i * everyMonths), day));
    if (date.getTime() > END.getTime()) continue;
    const at = Array.isArray(amount) ? (amount[i] ?? amount[amount.length - 1]!) : amount;
    out.push({ date, amount: new Decimal(at), label });
  }
  return out;
}

const labels = (rows: { label: string }[]) => rows.map((r) => r.label);

describe('the merchant key', () => {
  it('strips type prefixes, dates and card numbers to a stable key', () => {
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

describe('what the detector must see', () => {
  it('reports a direct debit charged the same day for a year', () => {
    const rows = detectRecurring(monthly('PRLV SEPA EDF CLIENTS', 8, 118, 12), END);
    expect(rows).toEqual([{ label: 'Edf Clients', amount: '118.00', cycle: 1, kind: 'expense' }]);
  });

  it('reports one whose day slides: the 3rd, then the 5th, then the 2nd', () => {
    const drifted: RecurringCharge[] = [3, 5, 2, 4, 3, 6].map((day, i) => ({
      date: new Date(Date.UTC(2026, 7 - i, day)),
      amount: new Decimal(19.99),
      label: 'PRLV SEPA FREE MOBILE',
    }));
    expect(detectRecurring(drifted, END)).toEqual([
      { label: 'Free Mobile', amount: '19.99', cycle: 1, kind: 'expense' },
    ]);
  });

  it('keeps a debit dated the 31st, which some months push into the next one', () => {
    // Date.UTC(2026, 3, 31) is 1 May: the calendar month the charge lands in changes,
    // the month between one charge and the next does not.
    const rows = detectRecurring(monthly('PRLV SEPA VEOLIA', 31, 31.5, 6), END);
    expect(rows).toEqual([{ label: 'Veolia', amount: '31.50', cycle: 1, kind: 'expense' }]);
  });

  it('keeps a subscription through a price rise, and reports the median', () => {
    const priced = [10.99, 10.99, 10.99, 9.99, 9.99, 9.99];
    const rows = detectRecurring(monthly('PRLV SEPA SPOTIFY', 12, priced, 6), END);
    expect(rows).toEqual([{ label: 'Spotify', amount: '10.49', cycle: 1, kind: 'expense' }]);
  });

  it('reports a run of exactly three months, the floor', () => {
    expect(labels(detectRecurring(monthly('PRLV CRECHE', 4, 312, 3), END))).toEqual(['Creche']);
  });

  it('keeps a charge dated after today in the current month, dropped by the window', () => {
    // Day 20 has not come round in August, so the newest charge is July's. That is a
    // subscription in good standing, not a stale one.
    const rows = detectRecurring(monthly('PRLV SEPA SFR FIBRE', 20, 44.99, 12), END);
    expect(rows[0]).toEqual({ label: 'Sfr Fibre', amount: '44.99', cycle: 1, kind: 'expense' });
  });

  it('keeps only the tail, so an old one-off does not move the amount', () => {
    const charges = [
      ...monthly('CARTE DECATHLON', 10, 30, 5),
      ...monthly('CARTE DECATHLON', 10, 200, 1, { skip: 12 }),
    ];
    expect(detectRecurring(charges, END)).toEqual([
      { label: 'Decathlon', amount: '30.00', cycle: 1, kind: 'expense' },
    ]);
  });

  it('keeps a subscription that resumed after a gap', () => {
    const charges = [
      ...monthly('PRLV SEPA ORANGE', 12, 39.99, 3),
      ...monthly('PRLV SEPA ORANGE', 12, 39.99, 3, { skip: 4 }),
    ];
    expect(detectRecurring(charges, END)).toEqual([
      { label: 'Orange', amount: '39.99', cycle: 1, kind: 'expense' },
    ]);
  });

  it('orders by what the month costs, biggest first', () => {
    const charges = [
      ...monthly('PRLV BOX INTERNET', 9, 40, 6),
      ...monthly('PRLV PRET IMMOBILIER', 5, 865, 6),
      ...monthly('PRLV MUTUELLE', 11, 68, 6),
      // 150 a quarter is 50 a month: below the 68 of a monthly charge.
      ...monthly('PRLV SEPA SUEZ EAU', 14, 150, 4, { everyMonths: 3 }),
    ];
    expect(labels(detectRecurring(charges, END))).toEqual([
      'Pret Immobilier',
      'Mutuelle',
      'Suez Eau',
      'Box Internet',
    ]);
  });

  it('shows at most twenty rows', () => {
    const charges = Array.from({ length: 25 }, (_, i) =>
      monthly(`PRLV ABONNEMENT ${'X'.repeat(i + 2)}`, 6, i + 1, 6),
    ).flat();
    const rows = detectRecurring(charges, END);
    expect(rows).toHaveLength(20);
    expect(rows[0]!.amount).toBe('25.00');
    expect(rows[19]!.amount).toBe('6.00');
  });
});

describe('the cycles longer than a month', () => {
  it.each([
    [2, 'CARTE UGC CINEMA', 'Ugc Cinema'],
    [3, 'PRLV SEPA SUEZ EAU', 'Suez Eau'],
    [4, 'PRLV ASSURANCE SCOLAIRE', 'Assurance Scolaire'],
    [6, 'PRLV CONTROLE CHAUDIERE', 'Controle Chaudiere'],
    [12, 'PRLV DGFIP TAXE FONCIERE', 'Dgfip Taxe Fonciere'],
  ])('reports a charge every %i months, and says which', (everyMonths, raw, label) => {
    const charges = monthly(raw, 15, 120, 3, { everyMonths });
    expect(detectRecurring(charges, END)).toEqual([
      { label, amount: '120.00', cycle: everyMonths, kind: 'expense' },
    ]);
  });

  it('keeps an annual charge paid eleven months ago', () => {
    const charges = monthly('PRLV DGFIP TAXE FONCIERE', 15, 1210, 3, { everyMonths: 12, skip: 11 });
    expect(detectRecurring(charges, END)).toHaveLength(1);
  });
});

describe('what the detector must refuse', () => {
  it('refuses two charges: one interval is a coincidence', () => {
    expect(detectRecurring(monthly('PRLV SEPA NETFLIX', 7, 13.49, 2), END)).toEqual([]);
  });

  it('refuses an annual tax seen twice: one interval is a coincidence', () => {
    const charges = monthly('PRLV DGFIP TAXE FONCIERE', 15, 1210, 2, { everyMonths: 12 });
    expect(detectRecurring(charges, END)).toEqual([]);
  });

  it('refuses a charge every 5 months, which is no cycle a bill keeps', () => {
    const charges = monthly('PRLV SEPA ENTRETIEN', 9, 80, 4, { everyMonths: 5 });
    expect(detectRecurring(charges, END)).toEqual([]);
  });

  it('refuses a quarterly bill whose last quarter never came', () => {
    const charges = monthly('PRLV SEPA SUEZ EAU', 14, 142, 4, { everyMonths: 3, skip: 4 });
    expect(detectRecurring(charges, END)).toEqual([]);
  });

  it('refuses a cycle that resumed too recently to have shown a cadence', () => {
    // Six charges, but the month the reader skipped cuts the run at two, and two
    // charges make one interval.
    const charges = [
      ...monthly('PRLV SEPA ORANGE', 12, 39.99, 2),
      ...monthly('PRLV SEPA ORANGE', 12, 39.99, 4, { skip: 3 }),
    ];
    expect(detectRecurring(charges, END)).toEqual([]);
  });

  it('refuses a supermarket visited several times a month', () => {
    const charges: RecurringCharge[] = [];
    for (let age = 0; age < 12; age++) {
      for (const day of [3, 9, 14, 21, 27]) {
        if (age === 0 && day > 17) continue;
        charges.push({
          date: new Date(Date.UTC(2026, 7 - age, day)),
          amount: new Decimal(12 + ((age * 7 + day) % 140)),
          label: 'CARTE CARREFOUR MARKET',
        });
      }
    }
    expect(detectRecurring(charges, END)).toEqual([]);
  });

  it('refuses a merchant charged twice a month for the same amount', () => {
    const charges = [
      ...monthly('PRLV SALLE DE SPORT', 5, 32, 8),
      ...monthly('PRLV SALLE DE SPORT', 16, 32, 8),
    ];
    expect(detectRecurring(charges, END)).toEqual([]);
  });

  it('refuses a petrol station: monthly, but never the same amount', () => {
    const spread = [42, 89, 55, 78, 61, 90, 47, 83];
    expect(detectRecurring(monthly('CARTE TOTALENERGIES', 13, spread, 8), END)).toEqual([]);
  });

  it('refuses a subscription cancelled five months ago', () => {
    const charges = monthly('PRLV SEPA DEEZER', 13, 11.99, 8, { skip: 5 });
    expect(detectRecurring(charges, END)).toEqual([]);
  });

  it('refuses a label that normalizes to nothing', () => {
    const charges = monthly('VIR 12/03/26', 6, 50, 6);
    expect(detectRecurring(charges, END)).toEqual([]);
  });
});

/**
 * The tolerance is a trade, and the trade is written down: a subscription going from
 * 9,99 to 10,99 stays one subscription, and a bill that swings by half does not.
 */
describe('how far the amount may move', () => {
  it('accepts a small subscription moving by one euro', () => {
    const charges = monthly('PRLV SEPA ICLOUD', 6, [3.99, 3.99, 2.99, 2.99, 2.99, 2.99], 6);
    expect(detectRecurring(charges, END)).toHaveLength(1);
  });

  it('accepts a metered bill wobbling by a few euros around its instalment', () => {
    const charges = monthly('PRLV SEPA ENGIE GAZ', 10, [88, 84, 86, 89, 83, 86], 6);
    expect(detectRecurring(charges, END)).toEqual([
      { label: 'Engie Gaz', amount: '86.00', cycle: 1, kind: 'expense' },
    ]);
  });

  it('refuses a bill that doubles in winter', () => {
    const charges = monthly('PRLV SEPA CHAUFFAGE', 10, [60, 62, 140, 155, 61, 59], 6);
    expect(detectRecurring(charges, END)).toEqual([]);
  });
});
