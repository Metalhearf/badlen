import { describe, it, expect } from 'vitest';
import { accountCategoryOf, categoryLabel } from '@badlen/shared';
import { FeesService } from './fees.service';
import type { PositionsService } from '../positions/positions.service';
import type { ValuationService } from '../accounts/valuation.service';
import { emptyDatabase } from '../common/test-db';

/** One account row as the platform-fee reading selects it. */
interface AccountRow {
  id: string;
  name: string;
  type: string;
  realEstateKind: string | null;
  archivedAt: Date | null;
  platformFeeAnnual: string | null;
  platformFeeAnnualPct: string | null;
}

/** An operation carrying a fee or a tax, and the account it sits on. */
interface Operation {
  fee: string | null;
  tax: string | null;
  date: Date;
  account: Pick<AccountRow, 'id' | 'name' | 'type'> & Partial<AccountRow>;
}

/** A dated order and the brokerage it paid. */
interface Order {
  accountId: string;
  assetId: string | null;
  fee: string;
  date: Date;
}

/**
 * The positions result and the wealth screen's values are doubles; the rows the page reads
 * itself are seeded: the operations, the dated orders, the lines still held, and the
 * accounts the declared platform fees are read off.
 *
 * `orders` are `Trade` rows and `lines` the `(accountId, assetId)` pairs still held. They
 * default to an empty portfolio, so every case written before the orders were read keeps
 * saying what it said: no order, no bar of brokerage.
 *
 * `accounts` defaults to none, which is a reader with nothing to declare anything for
 * rather than a reader who declared nothing, so every case written before the platform
 * fees existed keeps its figures. An account an operation, an order or a line sits on is
 * on file all the same, declaring nothing; no case reading the platform fees names one
 * the list does not. `values` is each account's value on the wealth screen.
 */
async function makeService(
  positions: unknown[],
  txs: Operation[],
  orders: Order[] = [],
  lines: {
    accountId: string;
    assetId: string;
    account: { type: string };
    asset: { kind: string };
  }[] = [],
  accounts: AccountRow[] = [],
  values: Record<string, string> = {},
) {
  const positionsService = {
    computeForUser: () => Promise.resolve({ positions }),
  } as unknown as PositionsService;
  const valuation = {
    computeForUser: () =>
      Promise.resolve({
        accounts: Object.entries(values).map(([id, valueEur]) => ({ id, valueEur })),
      }),
  } as unknown as ValuationService;

  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'u', email: 'u@example.test', username: 'u', passwordHash: 'x' }]);
  const accountRows = new Map<string, Partial<AccountRow>>();
  const assetKinds = new Map<string, string>();
  const onFile = (id: string, row: Partial<AccountRow>) =>
    accountRows.set(id, { name: 'PEA', type: 'pea', ...accountRows.get(id), ...row });
  for (const t of txs) onFile(t.account.id, t.account);
  for (const o of orders) {
    onFile(o.accountId, {});
    if (o.assetId) assetKinds.set(o.assetId, assetKinds.get(o.assetId) ?? 'etf');
  }
  for (const l of lines) {
    onFile(l.accountId, { type: l.account.type });
    assetKinds.set(l.assetId, l.asset.kind);
  }
  for (const a of accounts) onFile(a.id, a);
  await seed(
    'Account',
    [...accountRows].map(([id, row]) => ({ ...row, id, userId: 'u' })),
  );
  await seed(
    'Asset',
    [...assetKinds].map(([id, kind]) => ({ id, userId: 'u', name: id, kind })),
  );
  await seed(
    'Holding',
    lines.map((l) => ({ accountId: l.accountId, assetId: l.assetId, quantity: '1' })),
  );
  await seed(
    'Transaction',
    txs.map((t, i) => ({
      accountId: t.account.id,
      date: t.date,
      amount: '0',
      fee: t.fee,
      tax: t.tax,
      label: 'Frais',
      searchText: 'frais',
      dedupHash: `op-${i}`,
    })),
  );
  await seed(
    'Trade',
    orders.map((o) => ({
      ...o,
      userId: 'u',
      side: 'buy',
      quantity: '1',
      unitPrice: '100',
      amount: '100',
    })),
  );
  return new FeesService(db, positionsService, valuation);
}

/** An account the reader has declared nothing for, which is the ordinary state. */
const account = (over: Partial<AccountRow> = {}): AccountRow => ({
  id: 'a1',
  name: 'PEA',
  type: 'pea',
  realEstateKind: null,
  archivedAt: null,
  platformFeeAnnual: null,
  platformFeeAnnualPct: null,
  ...over,
});

/** One dated order and the fee it paid, on the line `held` names by default. */
const order = (over: Partial<Order> = {}): Order => ({
  accountId: 'a1',
  assetId: 's1',
  fee: '4',
  date: new Date('2024-05-01'),
  ...over,
});
const held = [{ accountId: 'a1', assetId: 's1', account: { type: 'pea' }, asset: { kind: 'etf' } }];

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
  // Source: audit finding "A stock is listed as a fund and charged the average fund fee".
  // 8 000 EUR of stock beside 10 000 EUR of a fund at 0.2 %: only the fund is charged.
  it('lists and charges the funds only, a share having no ongoing charge', async () => {
    const svc = await makeService(
      [
        pos({ id: 'fund', ter: 0.2, value: 10000 }),
        pos({ id: 'share', kind: 'stock', name: 'Air Solide', value: 8000 }),
      ],
      [],
    );
    const r = await svc.build('u');

    expect(r.funds.map((f) => f.holdingId)).toEqual(['fund']);
    expect(r.projected.terAmount).toBe(400);
    expect(r.investedValue).toBe(18000);
  });

  it('sums per-line fees and transaction fees, split by account', async () => {
    const svc = await makeService(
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
    // 5+2, on the PEA. The 3 of tax on the checking account is outside the invested book
    // and so outside every figure here, the bar of its year included.
    expect(r.transactionFees).toBe(7);
    expect(r.totalPaid).toBe(152);
    // a1 = 120 holding + 7 tx = 127; sorted desc
    expect(r.byAccount[0]).toMatchObject({ accountId: 'a1', fees: 127 });
    expect(r.byYear).toEqual([{ year: 2024, fees: 7 }]);
  });

  it('computes a weighted TER, annual cost and projection', async () => {
    const svc = await makeService(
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
    const svc = await makeService([pos({ value: 10000, ter: null })], []);
    const r = await svc.build('u');
    expect(r.avgTer).toBeNull();
    expect(r.projected.ter).toBe(0.2);
    expect(r.projected.amount).toBe(400); // 10000 * 0.2% * 20
  });
});

/**
 * What the platform takes, in the three states the reader can be in: nothing declared, an
 * amount per year declared, a percentage of the account's value per year declared.
 *
 * The first is the one that matters most and the one this whole reading exists for. An
 * account nobody has answered for has to come back null and be counted as unanswered: a
 * zero there would have this page state that a broker charges nothing for holding an
 * account, which is a claim about somebody else's tariff and one nothing in this database
 * supports.
 */
describe('FeesService, the platform fees the reader declared', () => {
  it('answers null and counts the account when nothing is declared', async () => {
    const svc = await makeService(
      [pos({ value: 10000, ter: 0.2 })],
      [],
      [],
      [],
      [account({ id: 'a1', name: 'PEA' }), account({ id: 'a2', name: 'CTO', type: 'cto' })],
    );
    const r = await svc.build('u');

    expect(r.platform.annual).toBeNull();
    expect(r.platform.undeclared).toBe(2);
    expect(r.platform.openAccounts).toBe(2);
    // Both accounts are listed all the same, each saying it was not told, by name.
    expect(r.platform.accounts).toEqual([
      {
        accountId: 'a2',
        name: 'CTO',
        category: 'investissement',
        archived: false,
        annual: null,
        annualPct: null,
      },
      {
        accountId: 'a1',
        name: 'PEA',
        category: 'investissement',
        archived: false,
        annual: null,
        annualPct: null,
      },
    ]);
    // And nothing of it reached the projection, which is therefore the funds' alone.
    expect(r.projected.platformAmount).toBe(0);
    expect(r.projected.terAmount).toBe(400);
    expect(r.projected.amount).toBe(400);
  });

  it('carries a declared annual amount into the projection and nowhere else', async () => {
    const svc = await makeService(
      [pos({ accountId: 'a1', value: 10000, ter: 0.2, feesTotal: 60 })],
      [],
      [],
      [],
      [
        account({ id: 'a1', name: 'PEA', platformFeeAnnual: '24.00' }),
        account({ id: 'a2', name: 'CTO', type: 'cto', platformFeeAnnual: '12.50' }),
      ],
    );
    const r = await svc.build('u');

    expect(r.platform.annual).toBe(36.5);
    expect(r.platform.undeclared).toBe(0);
    // 36.50 a year over the twenty years the projection runs, on top of the funds' own
    // 10 000 * 0.2 % * 20 = 400.
    expect(r.projected.platformAmount).toBe(730);
    expect(r.projected.terAmount).toBe(400);
    expect(r.projected.amount).toBe(1130);
    // A tariff is not a euro that was paid: nothing about it enters what has been paid,
    // the per-account split of it, the annual bars, or the ratio built on the total.
    expect(r.totalPaid).toBe(60);
    expect(r.byAccount).toEqual([
      { accountId: 'a1', name: 'PEA', category: 'investissement', fees: 60 },
    ]);
    expect(r.byYear).toEqual([]);
    expect(r.pctOfInvested).toBe(0.6); // 60 / 10000, untouched by the 36.50 a year
  });

  it('leaves a closed account out of the annual figure and of the unanswered count', async () => {
    const svc = await makeService(
      [],
      [],
      [],
      [],
      [
        account({ id: 'a1', name: 'PEA', platformFeeAnnual: '24.00' }),
        account({ id: 'a2', name: 'Ancien CTO', type: 'cto', archivedAt: new Date('2023-01-01') }),
      ],
    );
    const r = await svc.build('u');

    // The closed account is listed and flagged, so nothing the reader owns is invisible,
    // but it is charged nothing next year: outside the annual figure, and not a gap in it.
    expect(r.platform.annual).toBe(24);
    expect(r.platform.openAccounts).toBe(1);
    expect(r.platform.undeclared).toBe(0);
    expect(r.platform.accounts[0]).toMatchObject({ name: 'Ancien CTO', archived: true });
  });

  it('reads a declared rate off the value the wealth screen gives the account', async () => {
    const svc = await makeService(
      [pos({ accountId: 'a1', value: 10000, ter: 0.2 })],
      [],
      [],
      [],
      [
        account({ id: 'a1', name: 'Assurance-vie', type: 'av', platformFeeAnnualPct: '0.6000' }),
        account({ id: 'a2', name: 'CTO', type: 'cto', platformFeeAnnual: '12.00' }),
      ],
      { a1: '25000.00', a2: '8000.00' },
    );
    const r = await svc.build('u');

    // 0.6 % of 25 000 is 150 a year, beside the 12 typed in euros.
    expect(r.platform.accounts[0]).toMatchObject({ annual: 150, annualPct: 0.6 });
    expect(r.platform.accounts[1]).toMatchObject({ annual: 12, annualPct: null });
    expect(r.platform.annual).toBe(162);
    expect(r.platform.undeclared).toBe(0);
    // Held flat over the twenty years, like the funds' own 400.
    expect(r.projected.platformAmount).toBe(3240);
    expect(r.projected.amount).toBe(3640);
    expect(r.totalPaid).toBe(0);
  });

  it('treats a declared zero as an answer and not as a silence', async () => {
    // A reader who read their statement and found no custody fee has told us something,
    // and it is the opposite of the account that says nothing. The count of unanswered
    // accounts has to drop, and the annual figure has to be a stated zero rather than a
    // null: the projection is complete for this reader, and the screen may say so.
    const svc = await makeService(
      [pos({ value: 10000, ter: 0.2 })],
      [],
      [],
      [],
      [account({ id: 'a1', platformFeeAnnual: '0.00' })],
    );
    const r = await svc.build('u');

    expect(r.platform.undeclared).toBe(0);
    expect(r.platform.annual).toBe(0);
    expect(r.platform.accounts[0]).toMatchObject({ annual: 0, annualPct: null });
    expect(r.projected.platformAmount).toBe(0);
    expect(r.projected.amount).toBe(400);
  });

  it('answers zero for a rate on an account worth nothing, and still counts it as told', async () => {
    const svc = await makeService(
      [],
      [],
      [],
      [],
      [account({ id: 'a1', platformFeeAnnualPct: '0.5' })],
    );
    const r = await svc.build('u');
    expect(r.platform.undeclared).toBe(0);
    expect(r.platform.annual).toBe(0);
    expect(r.platform.accounts[0]).toMatchObject({ annual: 0, annualPct: 0.5 });
  });
});

/**
 * The card that shows what each year cost, and the half of it that lives on the orders.
 *
 * A line's fees arrive as one cumulative figure, so the year they were paid in can only be
 * read off the dated orders that paid them. Built out of the operations alone, this card
 * showed nothing at all for a portfolio whose whole fee history is brokerage, which is
 * every portfolio of dated buys.
 */
describe('FeesService: the fees per year', () => {
  it("counts an order's brokerage in the year it was paid", async () => {
    const r = await (
      await makeService(
        [pos({ accountId: 'a1', feesTotal: 11 })],
        [{ fee: '5', tax: null, date: new Date('2024-03-01'), account: acc('a1') }],
        [
          order({ fee: '4', date: new Date('2024-05-01') }),
          order({ fee: '7', date: new Date('2025-02-01') }),
        ],
        held,
      )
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

  it("ignores the brokerage of a deleted line's orders", async () => {
    // Deleting a held line leaves its orders on file. Their fees are in no total on this
    // page, so a bar carrying them would be a year nothing else on the page agrees with.
    const r = await (
      await makeService([], [], [order({ fee: '9', assetId: 'gone' }), order({ fee: '4' })], held)
    ).build('u');
    expect(r.byYear).toEqual([{ year: 2024, fees: 4 }]);
  });

  // The same security held on two accounts is two lines, and an order names both.
  it('attaches an order to the line, not to the asset alone', async () => {
    const r = await (
      await makeService([], [], [order({ accountId: 'a2', fee: '9' }), order({ fee: '4' })], held)
    ).build('u');
    expect(r.byYear).toEqual([{ year: 2024, fees: 4 }]);
  });

  // The year is read in UTC for an order exactly as it is for an operation.
  it('files an order by its UTC year', async () => {
    const r = await (
      await makeService(
        [],
        [],
        [order({ fee: '6', date: new Date('2025-01-01T00:30:00+02:00') })],
        held,
      )
    ).build('u');
    expect(r.byYear).toEqual([{ year: 2024, fees: 6 }]);
  });

  // A fee typed on a line carries no date, so it is in the totals and in no bar. The bars
  // adding up to less than what was paid is the honest answer, not a missing year.
  it('does not date fees stated on the line itself', async () => {
    const r = await (await makeService([pos({ feesTotal: 80 })], [])).build('u');
    expect(r.totalPaid).toBe(80);
    expect(r.byYear).toEqual([]);
  });
});

describe('FeesService: edge cases', () => {
  it('serves an empty journal with no position and no transaction', async () => {
    const r = await (await makeService([], [])).build('u');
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
    expect(r.projected).toEqual({
      years: 20,
      ter: 0.2,
      amount: 0,
      terAmount: 0,
      platformAmount: 0,
    });
  });

  it('ignores a transaction whose fee and tax cancel out', async () => {
    // A fee charged and refunded on the same line: no euro paid, so no year and
    // no account line either.
    const svc = await makeService(
      [],
      [{ fee: '5', tax: '-5', date: new Date('2024-03-01'), account: acc('a1') }],
    );
    const r = await svc.build('u');
    expect(r.transactionFees).toBe(0);
    expect(r.byYear).toEqual([]);
    expect(r.byAccount).toEqual([]);
  });

  it('subtracts a fee refund from the total', async () => {
    const svc = await makeService(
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
  it('files a transaction by its UTC year', async () => {
    const svc = await makeService(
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
  it('rounds to the cent once, on the sum', async () => {
    const svc = await makeService(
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

  it('adds cents up without floating drift', async () => {
    // 0.1 + 0.2 is 0.30000000000000004 in floats.
    const r = await (
      await makeService([pos({ id: 'h1', feesTotal: 0.1 }), pos({ id: 'h2', feesTotal: 0.2 })], [])
    ).build('u');
    expect(r.holdingsFees).toBe(0.3);
    expect(r.totalPaid).toBe(0.3);
  });

  it('creates no account row for fees of zero', async () => {
    const r = await (
      await makeService([pos({ feesTotal: 0 }), pos({ id: 'h2', feesTotal: null })], [])
    ).build('u');
    expect(r.byAccount).toEqual([]);
  });

  // A TER entered as zero is a declared rate, not a missing one: the projection
  // must not silently replace it with the assumed 0.2 %.
  it('respects a TER declared as zero instead of the default rate', async () => {
    const r = await (await makeService([pos({ value: 10000, ter: 0 })], [])).build('u');
    expect(r.avgTer).toBe(0);
    expect(r.projected).toEqual({ years: 20, ter: 0, amount: 0, terAmount: 0, platformAmount: 0 });
  });

  // A coin is outside this page on both sides of the ratio, and that is the whole of the
  // rule: its forty euros counted above a base it was absent from is what made the fees
  // page and the advice card print two totals for one sentence. The ratio is then absent
  // and not zero, a reader holding nothing else having nothing to divide by.
  it("leaves a coin's fees out of the total as well as out of the base", async () => {
    const r = await (
      await makeService([pos({ kind: 'crypto', value: 5000, feesTotal: 40 })], [])
    ).build('u');
    expect(r.totalPaid).toBe(0);
    expect(r.byAccount).toEqual([]);
    expect(r.investedValue).toBe(0);
    expect(r.pctOfInvested).toBeNull();
    expect(r.funds).toEqual([]);
  });

  it('states the fees against the invested value as a percentage', async () => {
    const r = await (await makeService([pos({ value: 10000, feesTotal: 250 })], [])).build('u');
    expect(r.pctOfInvested).toBe(2.5);
  });

  it('computes no average TER over lines with no value', async () => {
    const r = await (await makeService([pos({ value: 0, ter: 0.3 })], [])).build('u');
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
describe('FeesService: when the default rate enters the projection', () => {
  it('projects the lines with no TER at the average rate, not at the default', async () => {
    const r = await (
      await makeService(
        [pos({ id: 'h1', value: 10000, ter: 0.1 }), pos({ id: 'h2', value: 30000, ter: null })],
        [],
      )
    ).build('u');
    // The average is weighted over the 10 000 that declares a rate, and the rate then
    // covers the 30 000 that declares none.
    expect(r.avgTer).toBe(0.1);
    expect(r.investedValue).toBe(40000);
    expect(r.projected).toEqual({
      years: 20,
      ter: 0.1,
      amount: 800,
      terAmount: 800,
      platformAmount: 0,
    });
    // 10 000 at 0.10 % plus 30 000 at the assumed 0.20 %, over twenty years.
    expect(r.projected.amount).not.toBe(1400);
  });

  it('keeps the average rate even when it far exceeds the default', async () => {
    const r = await (
      await makeService(
        [pos({ id: 'h1', value: 10000, ter: 1.5 }), pos({ id: 'h2', value: 30000, ter: null })],
        [],
      )
    ).build('u');
    expect(r.projected).toEqual({
      years: 20,
      ter: 1.5,
      amount: 12000,
      terAmount: 12000,
      platformAmount: 0,
    });
    // The per-line reading, 150 + 60 a year, would have been 4 200.
    expect(r.projected.amount).not.toBe(4200);
  });

  it('applies the default rate only when no line declares a TER', async () => {
    const r = await (
      await makeService(
        [pos({ id: 'h1', value: 10000, ter: null }), pos({ id: 'h2', value: 30000, ter: null })],
        [],
      )
    ).build('u');
    expect(r.avgTer).toBeNull();
    expect(r.projected).toEqual({
      years: 20,
      ter: 0.2,
      amount: 1600,
      terAmount: 1600,
      platformAmount: 0,
    });
  });

  it('guesses only the projection: everything else is what was stated', async () => {
    const r = await (
      await makeService(
        [pos({ id: 'h1', value: 10000, ter: null, feesTotal: 12 })],
        [{ fee: '3', tax: '1', date: new Date('2025-02-01'), account: acc('a') }],
      )
    ).build('u');
    expect(r.holdingsFees).toBe(12);
    expect(r.transactionFees).toBe(4);
    expect(r.totalPaid).toBe(16);
    expect(r.avgTer).toBeNull();
    expect(r.funds[0]!.annualCost).toBeNull();
    // The one figure nothing in the reader's data supports.
    expect(r.projected).toEqual({
      years: 20,
      ter: 0.2,
      amount: 400,
      terAmount: 400,
      platformAmount: 0,
    });
  });
});

/**
 * `feesTotal` and `ter` are disjoint on the row they arrive on.
 *
 * The euro figure of a line is not the cost of ownership with the TER folded in, whatever
 * a comment on positions.service.ts or on the analytics dto might make it sound like. This
 * page is where the two are consumed side by side, so it is where a folding would show as
 * a double count: what the reader has paid comes from
 * `feesTotal` alone, and what the fund charges is `value` times `ter`, forward-looking.
 * No case above puts both on one line, which is exactly the case that tells them apart.
 */
describe('FeesService: the two fee figures of one line', () => {
  it('sums the stated fees and projects the TER, neither entering the other', async () => {
    const r = await (
      await makeService(
        [pos({ id: 'h1', value: 30000, ter: 0.2, feesTotal: 12 })],
        [{ fee: '3', tax: '1', date: new Date('2025-02-01'), account: acc('a') }],
      )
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
    expect(r.projected).toEqual({
      years: 20,
      ter: 0.2,
      amount: 1200,
      terAmount: 1200,
      platformAmount: 0,
    });
    // Which is the share of the invested value the reader has paid so far, on the 16.
    expect(r.pctOfInvested).toBeCloseTo(0.05, 6);
  });
});

/**
 * The category this page prints, and the one thing it must be: the category the rest of
 * the product prints for the same account.
 *
 * `real_estate` is one type covering two things, and `realEstateKind` is what tells a
 * share of paper real estate from a set of walls. This screen read the account's type
 * alone until 20 September 2026 and its query did not even select the kind, so an SCPI
 * was labelled "Immobilier" in its category columns while /patrimoine filed the very same
 * account under "Pierre-papier", one account, two categories, on two screens a reader
 * moves between. `accountCategoryOf` is the one answer both now give, and `categoryLabel`
 * is asserted beside it because the label is what the reader compares.
 *
 * The platform card is where a reader meets these two accounts: what was paid is the
 * invested book's, and a set of walls is not in it, so neither property pays a euro into
 * any total on this page.
 */
describe("FeesService: an account's category, the same as everywhere else", () => {
  const walls = account({
    id: 'mur',
    name: 'Studio locatif',
    type: 'real_estate',
    realEstateKind: 'locatif',
  });
  const paper = account({
    id: 'scpi',
    name: 'SCPI Pierre Tranquille',
    type: 'real_estate',
    realEstateKind: 'scpi',
  });

  /** The fees screen, over one reader holding both sorts of property. */
  const built = async () =>
    (
      await makeService(
        [],
        [
          { fee: '10', tax: null, date: new Date('2025-03-01'), account: walls },
          { fee: '4', tax: null, date: new Date('2025-03-01'), account: paper },
        ],
        [],
        [],
        [walls, paper],
      )
    ).build('u');

  it('keeps what a property paid off a page about the invested book', async () => {
    const r = await built();
    expect(r.byAccount).toEqual([]);
    expect(r.totalPaid).toBe(0);
  });

  it('says the same word on the platform fees card', async () => {
    const r = await built();
    // By name, the database's order: what this pins is the word each row carries, not
    // where the row sits.
    expect(r.platform.accounts.map((a) => [a.accountId, a.category])).toEqual([['scpi', 'papier']]);
  });

  // Source: audit finding "Frais asks for platform fees on a house, two loans and regulated
  // savings". Walls, loans and a Livret A cannot be billed a custody fee, so they are neither
  // asked for one nor counted as undeclared.
  it('asks no platform fee of a house, a loan or a passbook', async () => {
    const r = await (
      await makeService(
        [],
        [],
        [],
        [],
        [
          walls,
          account({ id: 'pret', name: 'Prêt immobilier', type: 'loan' }),
          account({ id: 'livret', name: 'Livret A', type: 'savings' }),
          account({ id: 'cto', name: 'CTO', type: 'cto' }),
        ],
      )
    ).build('u');

    expect(r.platform.accounts.map((a) => a.accountId)).toEqual(['cto']);
    expect(r.platform.openAccounts).toBe(1);
    expect(r.platform.undeclared).toBe(1);
  });

  it('shows the paper real estate category where the wealth screen shows it', async () => {
    const r = await built();
    const onFees = r.platform.accounts.find((a) => a.accountId === 'scpi')!.category;
    // What /patrimoine files the same account under, asked of the shared answer both
    // screens call: the test compares the two readings rather than a word typed twice.
    const onWealth = accountCategoryOf(paper);
    expect(onFees).toBe(onWealth);
    expect(categoryLabel(onFees, 'fr')).toBe('Pierre-papier');
    expect(categoryLabel(onFees, 'fr')).not.toBe(categoryLabel('immobilier', 'fr'));
  });
});
