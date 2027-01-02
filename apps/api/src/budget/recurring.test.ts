import { describe, it, expect } from 'vitest';
import { Decimal } from 'decimal.js';
import {
  cleanRecurringLabel,
  detectRecurring,
  normalizeRecurringKey,
  priced,
  type RecurringCharge,
} from './recurring';
import { buildDemoModel } from '../demo/demo-model';
import { demoTransactions } from '../demo/demo-transactions';
import { NON_EXPENSE_KEYS } from '../categories/default-taxonomy';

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

  it('writes it the French way, one capital to open it', () => {
    expect(cleanRecurringLabel(normalizeRecurringKey("PRLV FACTURE D'EAU"))).toBe("Facture d'eau");
  });
});

describe('what the detector must see', () => {
  it('reports a direct debit charged the same day for a year', () => {
    const rows = detectRecurring(monthly('PRLV SEPA EDF CLIENTS', 8, 118, 12), END);
    expect(rows).toEqual([
      { label: 'Edf clients', amount: '118.00', cycle: 1, perYear: 12, kind: 'expense' },
    ]);
  });

  it('reports one whose day slides: the 3rd, then the 5th, then the 2nd', () => {
    const drifted: RecurringCharge[] = [3, 5, 2, 4, 3, 6].map((day, i) => ({
      date: new Date(Date.UTC(2026, 7 - i, day)),
      amount: new Decimal(19.99),
      label: 'PRLV SEPA FREE MOBILE',
    }));
    expect(detectRecurring(drifted, END)).toEqual([
      { label: 'Free mobile', amount: '19.99', cycle: 1, perYear: 12, kind: 'expense' },
    ]);
  });

  it('keeps a debit dated the 31st, which some months push into the next one', () => {
    // Date.UTC(2026, 3, 31) is 1 May: the calendar month the charge lands in changes,
    // the month between one charge and the next does not.
    const rows = detectRecurring(monthly('PRLV SEPA VEOLIA', 31, 31.5, 6), END);
    expect(rows).toEqual([
      { label: 'Veolia', amount: '31.50', cycle: 1, perYear: 12, kind: 'expense' },
    ]);
  });

  it('keeps a subscription through a price rise, and reports the price paid now', () => {
    const priced = [10.99, 10.99, 10.99, 9.99, 9.99, 9.99];
    const rows = detectRecurring(monthly('PRLV SEPA SPOTIFY', 12, priced, 6), END);
    expect(rows).toEqual([
      {
        label: 'Spotify',
        amount: '10.99',
        cycle: 1,
        perYear: 12,
        previous: '9.99',
        changedOn: '2026-06-12',
        kind: 'expense',
      },
    ]);
  });

  it('reports a run of exactly three months, the floor', () => {
    expect(labels(detectRecurring(monthly('PRLV CRECHE', 4, 312, 3), END))).toEqual(['Creche']);
  });

  it('keeps a charge dated after today in the current month, dropped by the window', () => {
    // Day 20 has not come round in August, so the newest charge is July's. That is a
    // subscription in good standing, not a stale one.
    const rows = detectRecurring(monthly('PRLV SEPA SFR FIBRE', 20, 44.99, 12), END);
    expect(rows[0]).toEqual({
      label: 'Sfr fibre',
      amount: '44.99',
      cycle: 1,
      perYear: 12,
      kind: 'expense',
    });
  });

  it('keeps only the tail, so an old one-off does not move the amount', () => {
    const charges = [
      ...monthly('CARTE DECATHLON', 10, 30, 5),
      ...monthly('CARTE DECATHLON', 10, 200, 1, { skip: 12 }),
    ];
    expect(detectRecurring(charges, END)).toEqual([
      { label: 'Decathlon', amount: '30.00', cycle: 1, perYear: 12, kind: 'expense' },
    ]);
  });

  it('keeps a subscription through one missed charge', () => {
    const charges = [
      ...monthly('PRLV SEPA ORANGE', 12, 39.99, 3),
      ...monthly('PRLV SEPA ORANGE', 12, 39.99, 3, { skip: 4 }),
    ];
    expect(detectRecurring(charges, END)).toEqual([
      { label: 'Orange', amount: '39.99', cycle: 1, perYear: 12, kind: 'expense' },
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
      'Pret immobilier',
      'Mutuelle',
      'Suez eau',
      'Box internet',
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

  it('puts what the reader dismissed last and outside the twenty, marked', () => {
    const charges = Array.from({ length: 25 }, (_, i) =>
      monthly(`PRLV ABONNEMENT ${'X'.repeat(i + 2)}`, 6, i + 1, 6),
    ).flat();
    const rows = detectRecurring(charges, END, new Set([`Abonnement ${'x'.repeat(26)}`]));
    expect(rows).toHaveLength(21);
    expect(rows[19]!.amount).toBe('5.00');
    expect(rows[20]).toMatchObject({ amount: '25.00', dismissed: true });
    expect(rows.filter((r) => r.dismissed)).toHaveLength(1);
  });
});

describe('the cycles longer than a month', () => {
  it('reports an annual tax seen twice: a year between two charges is no coincidence', () => {
    const charges = monthly('PRLV DGFIP TAXE FONCIERE', 15, 1210, 2, { everyMonths: 12 });
    expect(detectRecurring(charges, END)).toEqual([
      { label: 'Dgfip taxe fonciere', amount: '1210.00', cycle: 12, perYear: 1, kind: 'expense' },
    ]);
  });

  it.each([
    [2, 'CARTE UGC CINEMA', 'Ugc cinema'],
    [3, 'PRLV SEPA SUEZ EAU', 'Suez eau'],
    [4, 'PRLV ASSURANCE SCOLAIRE', 'Assurance scolaire'],
    [6, 'PRLV CONTROLE CHAUDIERE', 'Controle chaudiere'],
    [12, 'PRLV DGFIP TAXE FONCIERE', 'Dgfip taxe fonciere'],
  ])('reports a charge every %i months, and says which', (everyMonths, raw, label) => {
    const charges = monthly(raw, 15, 120, 3, { everyMonths });
    expect(detectRecurring(charges, END)).toEqual([
      { label, amount: '120.00', cycle: everyMonths, perYear: 12 / everyMonths, kind: 'expense' },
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

  it('refuses two meals a year apart at one restaurant, paid by card', () => {
    const charges = [
      {
        date: new Date(Date.UTC(2025, 5, 14)),
        amount: new Decimal(96),
        label: 'CARTE 13/06/25 BISTROT CB*1234',
      },
      {
        date: new Date(Date.UTC(2024, 5, 14)),
        amount: new Decimal(124),
        label: 'CARTE 13/06/24 BISTROT CB*1234',
      },
    ];
    expect(detectRecurring(charges, END)).toEqual([]);
  });

  it('refuses two charges two years apart: no charge can be missed between two', () => {
    const charges = monthly('PRLV DGFIP TAXE FONCIERE', 15, 1210, 2, { everyMonths: 24, skip: 2 });
    expect(detectRecurring(charges, END)).toEqual([]);
  });

  it('refuses a charge every 5 months, which is no cycle a bill keeps', () => {
    const charges = monthly('PRLV SEPA ENTRETIEN', 9, 80, 4, { everyMonths: 5 });
    expect(detectRecurring(charges, END)).toEqual([]);
  });

  it('refuses a quarterly bill whose last two quarters never came', () => {
    const late = monthly('PRLV SEPA SUEZ EAU', 14, 142, 4, { everyMonths: 3, skip: 4 });
    expect(detectRecurring(late, END)).toHaveLength(1);
    const gone = monthly('PRLV SEPA SUEZ EAU', 14, 142, 4, { everyMonths: 3, skip: 7 });
    expect(detectRecurring(gone, END)).toEqual([]);
  });

  it('refuses a cycle that resumed too recently to have shown a cadence', () => {
    // Six charges, but the two months in a row the reader skipped cut the run at two,
    // and two charges make one interval.
    const charges = [
      ...monthly('PRLV SEPA ORANGE', 12, 39.99, 2),
      ...monthly('PRLV SEPA ORANGE', 12, 39.99, 4, { skip: 4 }),
    ];
    expect(detectRecurring(charges, END)).toEqual([]);
  });

  it('refuses a bimonthly charge read as a monthly one missing every other month', () => {
    const charges = monthly('PRLV SEPA ENTRETIEN', 9, 80, 6, { everyMonths: 2 });
    expect(detectRecurring(charges, END)).toEqual([expect.objectContaining({ cycle: 2 })]);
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

  it('refuses a few weeks of one price, too short to be a weekly habit', () => {
    const charges = Array.from({ length: 7 }, (_, i) => ({
      date: new Date(END.getTime() - i * 7 * 86_400_000),
      amount: new Decimal('4.50'),
      label: 'CB PANIER BIO',
    }));
    expect(detectRecurring(charges, END)).toEqual([]);
    const longer = [
      ...charges,
      { ...charges[6]!, date: new Date(END.getTime() - 49 * 86_400_000) },
    ];
    expect(detectRecurring(longer, END)).toEqual([
      expect.objectContaining({ cycle: 0, perYear: 52 }),
    ]);
  });

  it('refuses a merchant charged twice a month for the same amount', () => {
    const charges = [
      ...monthly('PRLV SALLE DE SPORT', 5, 32, 8),
      ...monthly('PRLV SALLE DE SPORT', 16, 32, 8),
    ];
    expect(detectRecurring(charges, END)).toEqual([]);
  });

  it('refuses a petrol station: monthly, but never the same amount', () => {
    const spread = [25, 89, 55, 78, 31, 90, 47, 83];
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

  it('accepts a metered bill wobbling by a few euros, at its last amount and no previous one', () => {
    const charges = monthly('PRLV SEPA ENGIE GAZ', 10, [88, 84, 86, 89, 83, 86], 6);
    expect(detectRecurring(charges, END)).toEqual([
      { label: 'Engie gaz', amount: '88.00', cycle: 1, perYear: 12, kind: 'expense' },
    ]);
  });

  it('accepts a utility bill moving by a third, at its last amount', () => {
    const charges = monthly('PRLV SEPA EDF', 10, [64, 70, 92, 99, 75, 66], 6);
    expect(detectRecurring(charges, END)).toEqual([
      { label: 'Edf', amount: '64.00', cycle: 1, perYear: 12, kind: 'expense' },
    ]);
  });

  it('refuses a bill that doubles in winter', () => {
    const charges = monthly('PRLV SEPA CHAUFFAGE', 10, [60, 62, 140, 155, 61, 59], 6);
    expect(detectRecurring(charges, END)).toEqual([]);
  });
});

/** A charge on a given day, at noon. */
const on = (y: number, m: number, day: number) => new Date(Date.UTC(y, m - 1, day, 12));
const charge = (date: Date, amount: string, label: string): RecurringCharge => ({
  date,
  amount: new Decimal(amount),
  label,
});
/** `count` charges `every` months apart from `start`, `skip` naming the ones that never came. */
function series(
  label: string,
  start: Date,
  every: number,
  count: number,
  amount: string | ((i: number) => string),
  skip: number[] = [],
): RecurringCharge[] {
  const out: RecurringCharge[] = [];
  for (let i = 0; i < count; i++) {
    if (skip.includes(i)) continue;
    const date = new Date(start);
    date.setUTCMonth(date.getUTCMonth() + i * every);
    out.push(charge(date, typeof amount === 'string' ? amount : amount(i), label));
  }
  return out;
}
/** What the card shows on `end`, the charges after it not having happened yet. */
const cardOn = (charges: RecurringCharge[], end: Date) =>
  detectRecurring(
    charges.filter((c) => c.date <= end),
    end,
  );
/** The ten instalments of an income tax, January to October, for each year given. */
const tenInstalments = (years: number[]) =>
  years.flatMap((y) =>
    Array.from({ length: 10 }, (_, m) => charge(on(y, m + 1, 15), '150', 'PRLV IMPOT MENSUALISE')),
  );

/** The seventeen cases of the quality pass of 2026-10-28, read on its last day. */
describe('the cases of the quality pass', () => {
  const END_QA = new Date(Date.UTC(2026, 9, 28, 23, 59, 59));
  const row = (label: string, amount: string, cycle: number, perYear: number) => ({
    label,
    amount,
    cycle,
    perYear,
    kind: 'expense',
  });

  it.each([
    [
      'a monthly subscription',
      series('PRLV SEPA STREAMFLIX 12345', on(2025, 1, 5), 1, 22, '15.99'),
      [row('Streamflix', '15.99', 1, 12)],
    ],
    [
      'a quarterly insurance',
      series('PRLV ASSUR HABITAT', on(2024, 1, 10), 3, 12, '120.00'),
      [row('Assur habitat', '120.00', 3, 4)],
    ],
    [
      'an annual tax over three years, at its last amount',
      ['1180', '1210', '1240'].map((a, i) => charge(on(2023 + i, 10, 15), a, 'PRLV TAXE FONCIERE')),
      [row('Taxe fonciere', '1240.00', 12, 1)],
    ],
    [
      'an annual tax seen twice only',
      [charge(on(2024, 10, 16), '900', 'PRLV CFE'), charge(on(2025, 10, 15), '920', 'PRLV CFE')],
      [row('Cfe', '920.00', 12, 1)],
    ],
    [
      'a bill every two months',
      series('PRLV EAU VILLE', on(2025, 2, 20), 2, 10, '60'),
      [row('Eau ville', '60.00', 2, 6)],
    ],
    [
      'a bill every six months',
      series('PRLV ASSUR AUTO', on(2024, 4, 2), 6, 6, '300'),
      [row('Assur auto', '300.00', 6, 2)],
    ],
    [
      'an electricity bill swinging from 60 to 140',
      series('PRLV ELEC FOURNISSEUR', on(2025, 1, 8), 1, 22, (i) =>
        (100 + 40 * Math.sin(i)).toFixed(2),
      ),
      [row('Elec fournisseur', (100 + 40 * Math.sin(21)).toFixed(2), 1, 12)],
    ],
    [
      'a missed charge two months ago',
      series('PRLV SALLE DE SPORT', on(2025, 1, 3), 1, 22, '35', [19]),
      [row('Salle de sport', '35.00', 1, 12)],
    ],
    [
      'a missed charge five months ago',
      series('PRLV MUSIQUE PLUS', on(2025, 1, 3), 1, 22, '10.99', [16]),
      [row('Musique plus', '10.99', 1, 12)],
    ],
    [
      'the last charge missed',
      series('PRLV CLOUD STOCKAGE', on(2025, 1, 25), 1, 21, '2.99', [20]),
      [row('Cloud stockage', '2.99', 1, 12)],
    ],
    [
      'a weekly basket',
      Array.from({ length: 100 }, (_, i) =>
        charge(new Date(on(2024, 12, 2).getTime() + i * 7 * 86_400_000), '4.50', 'CB PANIER BIO'),
      ),
      [row('Panier bio', '4.50', 0, 52)],
    ],
    [
      'a quarterly charge whose day moves by ten days',
      [
        [2025, 1, 5],
        [2025, 4, 14],
        [2025, 7, 3],
        [2025, 10, 12],
        [2026, 1, 2],
        [2026, 4, 13],
        [2026, 7, 4],
        [2026, 10, 10],
      ].map(([y, m, d]) => charge(on(y!, m!, d!), '45', 'PRLV MUTUELLE')),
      [],
    ],
  ] as const)('%s', (_, charges, expected) => {
    expect(cardOn([...charges], END_QA)).toEqual(expected);
  });

  it('keeps a gas bill moving by a fifth, at the last amount charged', () => {
    const charges = series('PRLV GAZ FOURNISSEUR', on(2025, 1, 8), 1, 22, (i) =>
      (50 * (1 + 0.2 * Math.sin(i * 1.3))).toFixed(2),
    );
    expect(cardOn(charges, END_QA)).toEqual([
      expect.objectContaining({ amount: charges.at(-1)!.amount.toFixed(2), cycle: 1 }),
    ]);
  });

  // H3: the price paid now, never a price nobody paid, and the rise said.
  it('keeps a subscription whose price rose by three euros, at the new price', () => {
    const charges = series('PRLV VIDEO PLUS', on(2025, 1, 12), 1, 22, (i) =>
      i < 18 ? '9.99' : '12.99',
    );
    expect(cardOn(charges, END_QA)).toEqual([
      { ...row('Video plus', '12.99', 1, 12), previous: '9.99', changedOn: '2026-07-12' },
    ]);
  });

  it('shows the new price after a rise halfway, not the 10,49 between the two', () => {
    const charges = series('PRLV PODCAST PRO', on(2025, 1, 12), 1, 22, (i) =>
      i < 11 ? '9.99' : '10.99',
    );
    expect(cardOn(charges, END_QA)).toEqual([
      { ...row('Podcast pro', '10.99', 1, 12), previous: '9.99', changedOn: '2025-12-12' },
    ]);
  });

  it('keeps a subscription the month its price rises', () => {
    const charges = series('PRLV VIDEO PLUS', on(2025, 1, 12), 1, 22, (i) =>
      i < 21 ? '9.99' : '17.99',
    );
    expect(cardOn(charges, END_QA)).toEqual([
      { ...row('Video plus', '17.99', 1, 12), previous: '9.99', changedOn: '2026-10-12' },
    ]);
  });

  it('stops saying the old price a year after the change', () => {
    const charges = series('PRLV VIDEO PLUS', on(2024, 1, 12), 1, 34, (i) =>
      i < 20 ? '9.99' : '12.99',
    );
    expect(cardOn(charges, END_QA)).toEqual([row('Video plus', '12.99', 1, 12)]);
  });

  // H2: two contracts with one creditor, told apart by their number only.
  // Decision 2 of 2026-10-29: the card names a line by its last four digits only.
  it('keeps two phone lines with one operator as two rows', () => {
    const charges = [
      ...series('PRLV SEPA MOBILO 0611111111', on(2025, 1, 6), 1, 22, '19.99'),
      ...series('PRLV SEPA MOBILO 0622222222', on(2025, 1, 6), 1, 22, '9.99'),
    ];
    expect(cardOn(charges, END_QA)).toEqual([
      row('Mobilo … 1111', '19.99', 1, 12),
      row('Mobilo … 2222', '9.99', 1, 12),
    ]);
  });

  // R1, B6: a number that changes every month names a due date or an invoice, not a line.
  it.each([
    [
      'a dated reference',
      (d: Date, line: string) =>
        `PRLV SEPA MOBILA ECH/${d.toISOString().slice(2, 10).replace(/-/g, '')} LIGNE ${line}`,
    ],
    [
      'an invoice number',
      (d: Date, line: string) =>
        `PRLV SEPA TELCO ${line} FACT ${d.toISOString().slice(0, 7).replace('-', '')}123`,
    ],
  ])('keeps two lines apart when their labels carry %s', (_, label) => {
    const line = (number: string, amount: string) =>
      series('', on(2025, 1, 5), 1, 22, amount).map((c) => ({
        ...c,
        label: label(c.date, number),
      }));
    const rows = cardOn([...line('0611111111', '19.99'), ...line('0622222222', '9.99')], END_QA);
    expect(rows.map((r) => [r.label.split(' ').at(-1), r.amount, r.perYear])).toEqual([
      ['1111', '19.99', 12],
      ['2222', '9.99', 12],
    ]);
  });

  it('keeps two contracts with short numbers apart', () => {
    const charges = [
      ...series('PRLV ASSURO CTR 1234', on(2025, 1, 10), 1, 22, '20'),
      ...series('PRLV ASSURO CTR 5678', on(2025, 1, 10), 1, 22, '35'),
    ];
    expect(cardOn(charges, END_QA)).toEqual([
      row('Assuro ctr 5678', '35.00', 1, 12),
      row('Assuro ctr 1234', '20.00', 1, 12),
    ]);
  });

  // R3: two quarterly contracts in turn are not one charge eight times a year.
  it('keeps two quarterly contracts a month apart as two rows', () => {
    const charges = [
      ...series('PRLV SEPA ASSURIO CONTRAT 4400112233', on(2024, 1, 10), 3, 12, '120'),
      ...series('PRLV SEPA ASSURIO CONTRAT 4400998877', on(2024, 2, 10), 3, 11, '110'),
    ];
    expect(cardOn(charges, END_QA)).toEqual([
      row('Assurio contrat … 2233', '120.00', 3, 4),
      row('Assurio contrat … 8877', '110.00', 3, 4),
    ]);
  });

  // B5: a price that rose twice is still the same subscription.
  it('keeps a subscription through two steep rises, each held', () => {
    const charges = series('PRLV CLOUD PRO', on(2025, 1, 12), 1, 22, (i) =>
      i < 8 ? '10' : i < 16 ? '20' : '40',
    );
    expect(cardOn(charges, END_QA)).toEqual([
      { ...row('Cloud pro', '40.00', 1, 12), previous: '20.00', changedOn: '2026-05-12' },
    ]);
  });

  // M1: ten instalments a year are ten, and the pause is no cancellation.
  it('counts an income tax paid January to October ten times a year', () => {
    expect(cardOn(tenInstalments([2024, 2025, 2026]), END_QA)).toEqual([
      row('Impot mensualise', '150.00', 1, 10),
    ]);
  });

  // R2: the first winter of the history is a pause too, once the next year starts on its day.
  it('counts it ten times a year from two years of history', () => {
    expect(cardOn(tenInstalments([2025, 2026]), on(2026, 12, 31))).toEqual([
      row('Impot mensualise', '150.00', 1, 10),
    ]);
    expect(cardOn(tenInstalments([2025, 2026]), on(2026, 2, 20))).toEqual([
      row('Impot mensualise', '150.00', 1, 10),
    ]);
  });

  it('keeps that tax on the card through its winter pause, every day of it', () => {
    const charges = tenInstalments([2024, 2025, 2026, 2027]);
    for (
      let day = on(2026, 10, 16);
      day <= on(2027, 3, 31);
      day = new Date(day.getTime() + 86_400_000)
    ) {
      expect(cardOn(charges, day), day.toISOString()).toEqual([
        row('Impot mensualise', '150.00', 1, 10),
      ]);
    }
  });

  // Decision 1 of 2026-10-29: a summer pause that slides by a month is still the yearly one.
  it('keeps a gym suspended in July and August, then in August and September', () => {
    const charges = series('PRLV SALLE DE SPORT', on(2025, 1, 3), 1, 24, '35', [6, 7, 19, 20]);
    for (
      let day = on(2026, 8, 1);
      day <= on(2026, 12, 31);
      day = new Date(day.getTime() + 86_400_000)
    ) {
      expect(cardOn(charges, day), day.toISOString()).toHaveLength(1);
    }
  });

  it('does not take a one-off three-month break for a yearly pause', () => {
    const charges = series('PRLV SALLE DE SPORT', on(2025, 1, 3), 1, 22, '35', [17, 18]);
    expect(cardOn(charges, on(2026, 9, 10))).toEqual([]);
  });

  // M2: one missed charge does not end a subscription, two in a row do.
  it('keeps a monthly subscription on every day around one missed charge', () => {
    const charges = series('PRLV SALLE DE SPORT', on(2025, 1, 3), 1, 24, '35', [17]);
    for (let day = on(2026, 5, 1); day <= END_QA; day = new Date(day.getTime() + 86_400_000)) {
      expect(cardOn(charges, day), day.toISOString()).toHaveLength(1);
    }
  });

  it('drops it once two charges in a row have not come', () => {
    const charges = series('PRLV SALLE DE SPORT', on(2025, 1, 3), 1, 18, '35');
    expect(cardOn(charges, on(2026, 8, 17))).toHaveLength(1);
    expect(cardOn(charges, on(2026, 8, 19))).toEqual([]);
  });
});

/** M5: the showcase of the card is the standing charges a household has, and nothing it shops for. */
describe("the demonstration's card", () => {
  it.each(['2026-10-28T09:00:00Z', '2026-03-01T09:00:00Z', '2027-01-31T21:00:00Z'])(
    'lists the bills and subscriptions only, read on %s',
    (iso) => {
      const now = new Date(iso);
      const charges = demoTransactions(buildDemoModel(now), now)
        .filter((tx) => tx.amount < 0 && !NON_EXPENSE_KEYS.has(tx.parent))
        .map((tx) => charge(tx.date, String(-tx.amount), tx.label.fr));
      expect(labels(detectRecurring(charges, now)).sort()).toEqual([
        'Abonnement streaming',
        'Abonnement transports',
        'Assurance habitation',
        'Box internet',
        'Cantine et périscolaire',
        "Facture d'eau",
        "Facture d'électricité",
        'Forfait mobile',
        'Mutuelle santé',
        'Prêt immobilier',
        'Prêt studio',
        'Salle de sport',
        'Taxe foncière',
      ]);
    },
  );

  // Decision 5 of 2026-10-29: no canteen in July and August, counted once a summer has been
  // seen since the eighteen months of the demonstration open.
  it.each(['2026-10-28T09:00:00Z', '2027-01-31T21:00:00Z'])(
    'counts the canteen ten times a year on %s',
    (iso) => {
      const now = new Date(iso);
      const charges = demoTransactions(buildDemoModel(now), now)
        .filter((tx) => tx.label.fr === 'Cantine et périscolaire')
        .map((tx) => charge(tx.date, String(-tx.amount), tx.label.fr));
      expect(detectRecurring(charges, now)).toEqual([expect.objectContaining({ perYear: 10 })]);
    },
  );
});

describe('reading the prices of a run', () => {
  // The rule as first written, slice by slice: the reference the fast reading must match.
  function slowPriced(amounts: Decimal[]): boolean {
    const agree = (xs: Decimal[]) => {
      const s = [...xs].sort((a, b) => a.comparedTo(b));
      const mid = s.length >> 1;
      const m = s.length % 2 ? s[mid]! : s[mid - 1]!.plus(s[mid]!).div(2);
      const tol = Decimal.max(m.mul('0.4'), 2);
      return s.every((a) => a.minus(m).abs().lte(tol));
    };
    const n = amounts.length;
    const tier = (i: number, j: number) => agree(amounts.slice(i, j));
    const exact = (i: number, j: number) => amounts.slice(i, j).every((a) => a.eq(amounts[i]!));
    const held: boolean[] = [];
    for (let i = n - 1; i > 0; i--) {
      held[i] = tier(i, n);
      for (let j = i + 3; j < n && !held[i]; j++) held[i] = exact(i, j) && held[j]!;
    }
    if (tier(0, n)) return true;
    for (let k = 1; k < n; k++) {
      if (!tier(0, k)) continue;
      if (tier(k, n) && (k >= 3 || n - k >= 3)) return true;
      for (let j = k + 3; j < n; j++) if (exact(k, j) && held[j]) return true;
    }
    return false;
  }

  it('answers what the slice-by-slice rule answers', () => {
    let seed = 7;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const prices = ['1.00', '9.99', '10.00', '11.50', '12.00', '30.00', '1000.00'];
    let agreed = 0;
    for (let round = 0; round < 1000; round++) {
      const n = 2 + Math.floor(rand() * 14);
      const amounts: Decimal[] = [];
      while (amounts.length < n) {
        const price = new Decimal(prices[Math.floor(rand() * prices.length)]!);
        for (let r = 1 + Math.floor(rand() * 5); r > 0 && amounts.length < n; r--)
          amounts.push(price);
      }
      expect(priced(amounts), amounts.join(' ')).toBe(slowPriced(amounts));
      if (priced(amounts)) agreed++;
    }
    // Both answers met often enough for the comparison to mean something.
    expect(agreed).toBeGreaterThan(100);
    expect(agreed).toBeLessThan(900);
  });

  it('reads ten merchants of 160 weekly charges whose last two swing, without a cubic cost', () => {
    const end = new Date(Date.UTC(2026, 10, 1));
    const charges = Array.from({ length: 10 }, (_, m) =>
      Array.from({ length: 160 }, (_, k) => ({
        date: new Date(end.getTime() - (159 - k) * 7 * 86_400_000),
        amount: new Decimal(k < 158 ? '100.00' : k === 158 ? '1.00' : '1000.00'),
        label: `PRLV MARCHAND ${'ABCDEFGHIJ'[m]}`,
      })),
    ).flat();
    const started = performance.now();
    detectRecurring(charges, end);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
