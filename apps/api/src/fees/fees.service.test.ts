import { describe, it, expect } from 'vitest';
import { FeesService } from './fees.service';
import type { PositionsService } from '../positions/positions.service';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * Minimal doubles: a positions result, a transactions query, and the two the dated
 * brokerage is read from.
 *
 * `orders` are `Trade` rows and `lines` the `(accountId, assetId)` pairs still held. They
 * default to an empty portfolio, so every case written before the orders were read keeps
 * saying what it said: no order, no bar of brokerage.
 */
function makeService(
  positions: unknown[],
  txs: unknown[],
  orders: unknown[] = [],
  lines: { accountId: string; assetId: string }[] = [],
) {
  const positionsService = {
    computeForUser: () => Promise.resolve({ positions }),
  } as unknown as PositionsService;
  const prisma = {
    transaction: { findMany: () => Promise.resolve(txs) },
    trade: { findMany: () => Promise.resolve(orders) },
    holding: { findMany: () => Promise.resolve(lines) },
  } as unknown as PrismaService;
  return new FeesService(prisma, positionsService);
}

/** One dated order and the fee it paid, on the line `held` names by default. */
const order = (over: Record<string, unknown> = {}) => ({
  accountId: 'a1',
  assetId: 's1',
  fee: '4',
  date: new Date('2024-05-01'),
  ...over,
});
const held = [{ accountId: 'a1', assetId: 's1' }];

const acc = (id: string) => ({ id, name: 'PEA', type: 'pea' });

const pos = (over: Record<string, unknown>) => ({
  id: 'h',
  accountId: 'a',
  name: 'Fund',
  accountName: 'PEA',
  accountType: 'pea',
  kind: 'etf',
  value: 10000,
  feesTotal: null,
  ter: null,
  ...over,
});

describe('FeesService', () => {
  it('sums per-line fees and transaction fees, split by account', async () => {
    const svc = makeService(
      [
        pos({ id: 'h1', accountId: 'a1', accountName: 'PEA', feesTotal: 120, value: 43000 }),
        pos({ id: 'h2', accountId: 'a2', accountName: 'CTO', feesTotal: 25, value: 8000 }),
      ],
      [
        {
          fee: '5',
          tax: '2',
          date: new Date('2024-03-01'),
          account: { id: 'a1', name: 'PEA', type: 'pea' },
        },
        {
          fee: null,
          tax: '3',
          date: new Date('2025-06-01'),
          account: { id: 'a3', name: 'Courant', type: 'checking' },
        },
      ],
    );
    const r = await svc.build('u');
    expect(r.holdingsFees).toBe(145);
    expect(r.transactionFees).toBe(10); // 5+2+3
    expect(r.totalPaid).toBe(155);
    // a1 = 120 holding + 7 tx = 127; sorted desc
    expect(r.byAccount[0]).toMatchObject({ accountId: 'a1', fees: 127 });
    expect(r.byYear).toEqual([
      { year: 2024, fees: 7 },
      { year: 2025, fees: 3 },
    ]);
  });

  it('computes a weighted TER, annual cost and projection', async () => {
    const svc = makeService(
      [pos({ id: 'h1', value: 10000, ter: 0.2 }), pos({ id: 'h2', value: 30000, ter: 0.1 })],
      [],
    );
    const r = await svc.build('u');
    // weighted TER = (10000*0.2 + 30000*0.1) / 40000 = 0.125, rounded to 0.13 for display
    expect(r.avgTer).toBe(0.13);
    expect(r.investedValue).toBe(40000);
    expect(r.projected.amount).toBe(1000); // 40000 * 0.125% * 20 (unrounded rate)
    expect(r.funds.find((f) => f.holdingId === 'h1')?.annualCost).toBe(20);
  });

  it('falls back to a default TER when none is set', async () => {
    const svc = makeService([pos({ value: 10000, ter: null })], []);
    const r = await svc.build('u');
    expect(r.avgTer).toBeNull();
    expect(r.projected.ter).toBe(0.2);
    expect(r.projected.amount).toBe(400); // 10000 * 0.2% * 20
  });
});

/**
 * The card that shows what each year cost, and the half of it that lives on the orders.
 *
 * A line's fees arrive as one cumulative figure, so the year they were paid in can only be
 * read off the dated orders that paid them. Built out of the operations alone, this card
 * showed nothing at all for a portfolio whose whole fee history is brokerage -- which is
 * every portfolio of dated buys.
 */
describe('FeesService: les frais par annee', () => {
  it('compte le courtage des ordres dans lannee ou il a ete paye', async () => {
    const r = await makeService(
      [pos({ accountId: 'a1', feesTotal: 11 })],
      [{ fee: '5', tax: null, date: new Date('2024-03-01'), account: acc('a1') }],
      [
        order({ fee: '4', date: new Date('2024-05-01') }),
        order({ fee: '7', date: new Date('2025-02-01') }),
      ],
      held,
    ).build('u');
    // 5 of operation in 2024, plus the 4 of brokerage of the same year; 7 in 2025.
    expect(r.byYear).toEqual([
      { year: 2024, fees: 9 },
      { year: 2025, fees: 7 },
    ]);
    // And the brokerage is not added to a total a second time: the line already carries it.
    expect(r.holdingsFees).toBe(11);
    expect(r.totalPaid).toBe(16);
  });

  it('ignore le courtage des ordres dune ligne supprimee', async () => {
    // Deleting a held line leaves its orders on file. Their fees are in no total on this
    // page, so a bar carrying them would be a year nothing else on the page agrees with.
    const r = await makeService(
      [],
      [],
      [order({ fee: '9', assetId: 'gone' }), order({ fee: '4' })],
      held,
    ).build('u');
    expect(r.byYear).toEqual([{ year: 2024, fees: 4 }]);
  });

  // The same security held on two accounts is two lines, and an order names both.
  it('rattache un ordre a la ligne, pas au seul actif', async () => {
    const r = await makeService(
      [],
      [],
      [order({ accountId: 'a2', fee: '9' }), order({ fee: '4' })],
      held,
    ).build('u');
    expect(r.byYear).toEqual([{ year: 2024, fees: 4 }]);
  });

  // The year is read in UTC for an order exactly as it is for an operation.
  it('classe un ordre par son annee UTC', async () => {
    const r = await makeService(
      [],
      [],
      [order({ fee: '6', date: new Date('2025-01-01T00:30:00+02:00') })],
      held,
    ).build('u');
    expect(r.byYear).toEqual([{ year: 2024, fees: 6 }]);
  });

  // A fee typed on a line carries no date, so it is in the totals and in no bar. The bars
  // adding up to less than what was paid is the honest answer, not a missing year.
  it('ne date pas des frais saisis sur la ligne elle-meme', async () => {
    const r = await makeService([pos({ feesTotal: 80 })], []).build('u');
    expect(r.totalPaid).toBe(80);
    expect(r.byYear).toEqual([]);
  });
});

describe('FeesService: cas limites', () => {
  it('renvoie un journal vide sans position ni transaction', async () => {
    const r = await makeService([], []).build('u');
    expect(r).toMatchObject({
      totalPaid: 0,
      holdingsFees: 0,
      transactionFees: 0,
      investedValue: 0,
      // Nothing paid over nothing held: no ratio, and the empty screen says so rather
      // than printing a percentage about a portfolio that does not exist.
      pctOfInvested: null,
      avgTer: null,
      byAccount: [],
      byYear: [],
      funds: [],
    });
    // No invested value to project on: the default rate applies to nothing.
    expect(r.projected).toEqual({ years: 20, ter: 0.2, amount: 0 });
  });

  it('ignore une transaction dont les frais et la taxe s annulent', async () => {
    // A fee charged and refunded on the same line: no euro paid, so no year and
    // no account line either.
    const svc = makeService(
      [],
      [{ fee: '5', tax: '-5', date: new Date('2024-03-01'), account: acc('a1') }],
    );
    const r = await svc.build('u');
    expect(r.transactionFees).toBe(0);
    expect(r.byYear).toEqual([]);
    expect(r.byAccount).toEqual([]);
  });

  it('soustrait un remboursement de frais du total', async () => {
    const svc = makeService(
      [],
      [
        { fee: '30', tax: null, date: new Date('2024-03-01'), account: acc('a1') },
        { fee: '-10', tax: null, date: new Date('2024-04-01'), account: acc('a1') },
      ],
    );
    const r = await svc.build('u');
    expect(r.transactionFees).toBe(20);
    expect(r.byYear).toEqual([{ year: 2024, fees: 20 }]);
  });

  // The year is read in UTC, so a transaction stamped just after midnight in
  // Paris on 1 January still belongs to the year before.
  it('classe une transaction par son annee UTC', async () => {
    const svc = makeService(
      [],
      [
        {
          fee: '7',
          tax: null,
          date: new Date('2025-01-01T00:30:00+02:00'),
          account: acc('a1'),
        },
      ],
    );
    const r = await svc.build('u');
    expect(r.byYear).toEqual([{ year: 2024, fees: 7 }]);
  });

  // Each total is rounded once, at the end: three half-cents are 1.5 cents in
  // the sum, which is what gets rounded, not three rounded zeros.
  it('arrondit au centime une seule fois, sur la somme', async () => {
    const svc = makeService(
      [
        pos({ id: 'h1', accountId: 'a1', feesTotal: 0.005 }),
        pos({ id: 'h2', accountId: 'a1', feesTotal: 0.005 }),
        pos({ id: 'h3', accountId: 'a1', feesTotal: 0.005 }),
      ],
      [],
    );
    const r = await svc.build('u');
    expect(r.holdingsFees).toBe(0.02);
    expect(r.byAccount[0]!.fees).toBe(0.02);
  });

  it('additionne des centimes sans derive flottante', async () => {
    // 0.1 + 0.2 is 0.30000000000000004 in floats.
    const r = await makeService(
      [pos({ id: 'h1', feesTotal: 0.1 }), pos({ id: 'h2', feesTotal: 0.2 })],
      [],
    ).build('u');
    expect(r.holdingsFees).toBe(0.3);
    expect(r.totalPaid).toBe(0.3);
  });

  it('ne cree pas de ligne de compte pour des frais nuls', async () => {
    const r = await makeService(
      [pos({ feesTotal: 0 }), pos({ id: 'h2', feesTotal: null })],
      [],
    ).build('u');
    expect(r.byAccount).toEqual([]);
  });

  // A TER entered as zero is a declared rate, not a missing one: the projection
  // must not silently replace it with the assumed 0.2 %.
  it('respecte un TER declare a zero au lieu du taux par defaut', async () => {
    const r = await makeService([pos({ value: 10000, ter: 0 })], []).build('u');
    expect(r.avgTer).toBe(0);
    expect(r.projected).toEqual({ years: 20, ter: 0, amount: 0 });
  });

  // Fees paid on a line that is not an investment (crypto here) still count as
  // paid, but there is no invested value to compare them to. The ratio is then absent
  // and not zero: this reader has paid forty euros to hold five thousand, and a tile
  // reading "0,00 %" over that is the division by zero answering a figure instead of
  // saying there is nothing to divide.
  it('compte les frais d une ligne non investie sans la mettre au denominateur', async () => {
    const r = await makeService([pos({ kind: 'crypto', value: 5000, feesTotal: 40 })], []).build(
      'u',
    );
    expect(r.totalPaid).toBe(40);
    expect(r.investedValue).toBe(0);
    expect(r.pctOfInvested).toBeNull();
    expect(r.funds).toEqual([]);
  });

  it('rapporte les frais a la valeur investie en pourcentage', async () => {
    const r = await makeService([pos({ value: 10000, feesTotal: 250 })], []).build('u');
    expect(r.pctOfInvested).toBe(2.5);
  });

  it('ne calcule pas de TER moyen sur des lignes sans valeur', async () => {
    const r = await makeService([pos({ value: 0, ter: 0.3 })], []).build('u');
    expect(r.avgTer).toBeNull();
    expect(r.funds[0]!.annualCost).toBe(0);
  });
});

/**
 * The 0.2 % default is a whole-portfolio fallback, not a per-line substitution.
 *
 * These pin the condition under which DEFAULT_TER_PCT is read at all, in both
 * directions: one declared rate anywhere is enough to keep the default out, whether it
 * sits under it or far above it, and the rate that then applies to the undeclared lines
 * is the average of the declared ones. Each case states the figure a per-line
 * substitution would have produced, so a change of side is visible rather than a
 * changed number.
 */
describe('FeesService: quand le taux par defaut entre dans la projection', () => {
  it('projette les lignes sans TER au taux moyen, pas au taux par defaut', async () => {
    const r = await makeService(
      [pos({ id: 'h1', value: 10000, ter: 0.1 }), pos({ id: 'h2', value: 30000, ter: null })],
      [],
    ).build('u');
    // The average is weighted over the 10 000 that declares a rate, and the rate then
    // covers the 30 000 that declares none.
    expect(r.avgTer).toBe(0.1);
    expect(r.investedValue).toBe(40000);
    expect(r.projected).toEqual({ years: 20, ter: 0.1, amount: 800 });
    // 10 000 at 0.10 % plus 30 000 at the assumed 0.20 %, over twenty years.
    expect(r.projected.amount).not.toBe(1400);
  });

  it('garde le taux moyen meme quand il depasse largement le taux par defaut', async () => {
    const r = await makeService(
      [pos({ id: 'h1', value: 10000, ter: 1.5 }), pos({ id: 'h2', value: 30000, ter: null })],
      [],
    ).build('u');
    expect(r.projected).toEqual({ years: 20, ter: 1.5, amount: 12000 });
    // The per-line reading, 150 + 60 a year, would have been 4 200.
    expect(r.projected.amount).not.toBe(4200);
  });

  it('n applique le taux par defaut que si aucune ligne ne declare de TER', async () => {
    const r = await makeService(
      [pos({ id: 'h1', value: 10000, ter: null }), pos({ id: 'h2', value: 30000, ter: null })],
      [],
    ).build('u');
    expect(r.avgTer).toBeNull();
    expect(r.projected).toEqual({ years: 20, ter: 0.2, amount: 1600 });
  });

  it('ne devine que la projection: tout le reste est ce qui a ete saisi', async () => {
    const r = await makeService(
      [pos({ id: 'h1', value: 10000, ter: null, feesTotal: 12 })],
      [{ fee: '3', tax: '1', date: new Date('2025-02-01'), account: acc('a') }],
    ).build('u');
    expect(r.holdingsFees).toBe(12);
    expect(r.transactionFees).toBe(4);
    expect(r.totalPaid).toBe(16);
    expect(r.avgTer).toBeNull();
    expect(r.funds[0]!.annualCost).toBeNull();
    // The one figure nothing in the reader's data supports.
    expect(r.projected).toEqual({ years: 20, ter: 0.2, amount: 400 });
  });
});

/**
 * `feesTotal` and `ter` are disjoint on the row they arrive on.
 *
 * Three comments used to present the euro figure of a line as the cost of ownership with
 * the TER folded in (positions.service.ts on the row itself, analytics dto and service on
 * the sum of them). This page is where the two are consumed side by side, so it is where
 * the folding would show as a double count: what the reader has paid comes from
 * `feesTotal` alone, and what the fund charges is `value` times `ter`, forward-looking.
 * No case above puts both on one line, which is exactly the case that tells them apart.
 */
describe('FeesService: les deux chiffres de frais dune meme ligne', () => {
  it('somme les frais saisis et projette le TER, sans que lun entre dans lautre', async () => {
    const r = await makeService(
      [pos({ id: 'h1', value: 30000, ter: 0.2, feesTotal: 12 })],
      [{ fee: '3', tax: '1', date: new Date('2025-02-01'), account: acc('a') }],
    ).build('u');

    // Paid, and typed by hand: the 12 of brokerage plus the 4 of the operation.
    expect(r.holdingsFees).toBe(12);
    expect(r.totalPaid).toBe(16);
    // 30 000 at 0.20 % is 60 a year of charges, and they are not in the total above:
    // 72 and 76 are what a `feesTotal` that carried the TER would have produced.
    expect(r.funds[0]!.annualCost).toBe(60);
    expect(r.holdingsFees).not.toBe(72);
    expect(r.totalPaid).not.toBe(76);
    // Charges already paid would be part of what the page calls paid, and would not be
    // projected again; they are only projected, over the twenty years ahead.
    expect(r.avgTer).toBe(0.2);
    expect(r.projected).toEqual({ years: 20, ter: 0.2, amount: 1200 });
    // Which is the share of the invested value the reader has paid so far, on the 16.
    expect(r.pctOfInvested).toBeCloseTo(0.05, 6);
  });
});
