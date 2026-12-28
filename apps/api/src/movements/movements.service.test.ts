import { describe, expect, it } from 'vitest';
import { foldForSearch } from '@badlen/shared';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { MovementsService, type MovementRow } from './movements.service';
import { MAX_PERIMETER_ACCOUNTS, perimeterIds } from './dto';

/**
 * A row read as the kind the case is about. A row of another kind stops here rather
 * than reading a field that shape does not have as `undefined`.
 */
function asKind<K extends MovementRow['kind']>(
  row: MovementRow,
  kind: K,
): Extract<MovementRow, { kind: K }> {
  if (row.kind !== kind) throw new Error(`expected a ${kind} row, got ${row.kind}`);
  return row as Extract<MovementRow, { kind: K }>;
}

/** The name a row shows. A balance step has none, and reads as null. */
const labelOf = (row: MovementRow) => (row.kind === 'balance' ? null : row.label);

/**
 * The movements of a perimeter, month by month.
 *
 * The three questions this list had to answer are the three groups below, and each one
 * was a decision that could have gone the other way:
 *
 *  - a movement is a cash flow OR a dated order, and the perimeter decides which of the
 *    two comes back by holding them, not a rule deciding which is allowed;
 *  - a month's figures are sums of same-kind amounts and never of both, because a
 *    purchase added into a net of salaries answers nothing;
 *  - "performance" belongs to a purchase and to nothing else on this list.
 *
 * Over a real PostgreSQL, so a forgotten `userId` genuinely brings back the other
 * reader's row.
 */

const JAN = new Date('2026-01-15T00:00:00.000Z');
const FEB_5 = new Date('2026-02-05T00:00:00.000Z');
const FEB_20 = new Date('2026-02-20T00:00:00.000Z');
const MAR = new Date('2026-03-10T00:00:00.000Z');

/**
 * A reader with a current account and a PEA, the second holding one line.
 *
 * Two accounts of two kinds on purpose: every assertion below about which movements a
 * perimeter brings back is only worth something if the perimeter could have brought back
 * the wrong ones.
 */
async function reader() {
  const { db, seed } = await emptyDatabase();
  await seed('User', [
    { id: 'u1', email: 'a@b.test', username: 'a', passwordHash: 'x', role: 'user' },
    { id: 'u2', email: 'c@d.test', username: 'c', passwordHash: 'x', role: 'user' },
  ]);
  await seed('Account', [
    { id: 'checking', userId: 'u1', name: 'Compte courant', type: 'checking' },
    { id: 'pea', userId: 'u1', name: 'PEA', type: 'pea' },
    { id: 'livret', userId: 'u1', name: 'Livret A', type: 'savings' },
    { id: 'livret2', userId: 'u1', name: 'LDDS', type: 'savings' },
    { id: 'theirs', userId: 'u2', name: 'Leur PEA', type: 'pea' },
  ]);
  await seed('Asset', [
    { id: 'etf', userId: 'u1', name: 'MSCI World', kind: 'etf', currency: 'EUR' },
    { id: 'usd', userId: 'u1', name: 'Nasdaq', kind: 'etf', currency: 'USD' },
  ]);
  await seed('Holding', [
    { id: 'line-etf', accountId: 'pea', assetId: 'etf', quantity: '10', costBasis: '1000' },
  ]);
  return { seed, service: new MovementsService(db) };
}

/** A cash flow, with the two ordering keys the real read breaks its ties on. */
function cash(id: string, accountId: string, date: Date, amount: string, label: string) {
  return {
    id,
    accountId,
    date,
    createdAt: date,
    amount,
    currency: 'EUR',
    label,
    type: null,
    fee: null,
    tax: null,
    note: null,
    categoryId: null,
    searchText: foldForSearch(label),
    dedupHash: id,
  };
}

/** A dated order. `amount` is gross and unsigned, as the column stores it. */
function lot(
  id: string,
  accountId: string,
  date: Date,
  side: string,
  quantity: string,
  unitPrice: string,
  amount: string,
  assetId: string | null = 'etf',
) {
  return {
    id,
    userId: accountId === 'theirs' ? 'u2' : 'u1',
    accountId,
    assetId,
    securityName: assetId === null ? 'Titre disparu' : null,
    date,
    createdAt: date,
    side,
    quantity,
    unitPrice,
    amount,
    fee: null,
    currency: 'EUR',
  };
}

/** A dated balance, and what the reader said the step ending on it was. */
function balance(
  id: string,
  accountId: string,
  date: Date,
  amount: string,
  changeKind: string | null = null,
) {
  return { id, accountId, date, balance: amount, currency: 'EUR', changeKind, createdAt: date };
}

describe('the step between two stated balances is a dated movement', () => {
  it('serves the difference, signed, on the date of the balance that closes it', async () => {
    const { seed, service } = await reader();
    await seed('ManualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_20, '8000.00'),
    ]);

    const answer = await service.list('u1', { accountIds: ['livret'], limit: 60 });

    expect(answer.months.flatMap((m) => m.movements)).toEqual([
      {
        kind: 'balance',
        // The closing balance's own id: this is what the qualification is written on.
        id: 'b2',
        date: '2026-02-20',
        fromDate: '2026-01-15',
        from: '7500',
        to: '8000',
        amount: '500.00',
        accountId: 'livret',
        accountName: 'Livret A',
        changeKind: null,
        // No operation on this account: the whole step is all that is known of it.
        explained: null,
        qualifiable: true,
      },
    ]);
    // One step and not two: the oldest balance opens nothing.
    expect(answer.total).toBe(1);
  });

  it('the oldest balance is the movement of nothing', async () => {
    const { seed, service } = await reader();
    await seed('ManualBalance', [balance('b1', 'livret', JAN, '7500.00')]);

    await expect(service.list('u1', { accountIds: ['livret'], limit: 60 })).resolves.toEqual({
      months: [],
      total: 0,
    });
  });

  it("never subtracts one account's balance from another's", async () => {
    const { seed, service } = await reader();
    await seed('ManualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret2', FEB_20, '200.00'),
    ]);

    // Two accounts, one balance each: neither opens a step, and reading across them
    // would invent a movement of -7 300 euros nobody made.
    await expect(
      service.list('u1', { accountIds: ['livret', 'livret2'], limit: 60 }),
    ).resolves.toEqual({ months: [], total: 0 });
  });

  it('a balance restated identically moves nothing and says nothing', async () => {
    const { seed, service } = await reader();
    await seed('ManualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_20, '7500.00'),
      balance('b3', 'livret', MAR, '7600.00'),
    ]);

    const answer = await service.list('u1', { accountIds: ['livret'], limit: 60 });

    // The step from February to March, and nothing between January and February.
    expect(answer.months.flatMap((m) => m.movements).map((m) => [m.date, m.amount])).toEqual([
      ['2026-03-10', '100.00'],
    ]);
    expect(answer.total).toBe(1);
  });

  it('a negative step is served negative', async () => {
    const { seed, service } = await reader();
    await seed('ManualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_20, '7000.00'),
    ]);

    const answer = await service.list('u1', { accountIds: ['livret'], limit: 60 });

    expect(answer.months[0]!.movements[0]!.amount).toBe('-500.00');
  });

  it('serves what the reader said about the step, and nothing when they said nothing', async () => {
    const { seed, service } = await reader();
    await seed('ManualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_5, '7600.00', 'earnings'),
      balance('b3', 'livret', MAR, '8600.00', 'transfer'),
    ]);

    const answer = await service.list('u1', { accountIds: ['livret'], limit: 60 });

    expect(
      answer.months.flatMap((m) => m.movements).map((m) => asKind(m, 'balance').changeKind),
    ).toEqual(['transfer', 'earnings']);
  });

  it("a value this build does not know is nobody's statement", async () => {
    const { seed, service } = await reader();
    await seed('ManualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      // What an edited export can land in the column: read back as "nobody has said".
      balance('b2', 'livret', FEB_20, '7600.00', 'dividende'),
    ]);

    const answer = await service.list('u1', { accountIds: ['livret'], limit: 60 });

    expect(asKind(answer.months[0]!.movements[0]!, 'balance').changeKind).toBe(null);
  });

  it("another reader's step does not come back", async () => {
    const { seed, service } = await reader();
    await seed('ManualBalance', [
      { ...balance('b1', 'theirs', JAN, '7500.00'), accountId: 'theirs' },
      { ...balance('b2', 'theirs', FEB_20, '8000.00'), accountId: 'theirs' },
    ]);

    await expect(service.list('u1', { accountIds: ['theirs'], limit: 60 })).resolves.toEqual({
      months: [],
      total: 0,
    });
  });

  it('mixes with the cash flows and the orders in one calendar', async () => {
    const { seed, service } = await reader();
    await seed('Transaction', [cash('t1', 'checking', MAR, '2600.00', 'Salaire')]);
    await seed('ManualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_20, '8000.00'),
    ]);

    const answer = await service.list('u1', {
      accountIds: ['checking', 'livret'],
      limit: 60,
    });

    expect(answer.months.map((m) => m.month)).toEqual(['2026-03', '2026-02']);
    expect(answer.months.flatMap((m) => m.movements).map((m) => m.kind)).toEqual([
      'transaction',
      'balance',
    ]);
    expect(answer.total).toBe(2);
  });
});

describe('what a month earned counts only the qualified steps', () => {
  it("sums the month's interest, and leaves the unqualified step out", async () => {
    const { seed, service } = await reader();
    await seed('ManualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_5, '7600.00', 'earnings'),
      balance('b3', 'livret', FEB_20, '7650.00', 'earnings'),
      balance('b4', 'livret2', FEB_20, '1000.00'),
      balance('b5', 'livret2', MAR, '1500.00'),
    ]);

    const answer = await service.list('u1', {
      accountIds: ['livret', 'livret2'],
      limit: 60,
    });

    const february = answer.months.find((m) => m.month === '2026-02')!;
    expect(february.earned).toBe('150.00');
    // March holds one step and nobody has said what it was: no figure at all rather
    // than a zero, which would read as a month that earned nothing.
    expect(answer.months.find((m) => m.month === '2026-03')!.earned).toBe(null);
  });

  it('a deposit is not a gain', async () => {
    const { seed, service } = await reader();
    await seed('ManualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_5, '7510.00', 'earnings'),
      balance('b3', 'livret', FEB_20, '8510.00', 'transfer'),
    ]);

    const answer = await service.list('u1', { accountIds: ['livret'], limit: 60 });

    expect(answer.months[0]!.earned).toBe('10.00');
    // And it stays out of the two figures a month already had: a step is neither a cash
    // flow the reader made nor money put into a position.
    expect(answer.months[0]!.cashNet).toBe(null);
    expect(answer.months[0]!.invested).toBe(null);
  });
});

describe('a movement is a cash flow or a dated order', () => {
  it('serves both, interleaved in one calendar', async () => {
    const { seed, service } = await reader();
    await seed('Transaction', [cash('t1', 'checking', FEB_20, '2600.00', 'Virement salaire')]);
    await seed('Trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00')]);

    const answer = await service.list('u1', { accountIds: ['checking', 'pea'], limit: 60 });

    expect(answer.months).toHaveLength(1);
    expect(answer.months[0]!.month).toBe('2026-02');
    // Newest first inside the month, whichever table the row came from.
    expect(answer.months[0]!.movements.map((m) => [m.kind, labelOf(m)])).toEqual([
      ['transaction', 'Virement salaire'],
      ['lot', 'MSCI World'],
    ]);
    expect(answer.total).toBe(2);
  });

  it('says which order is the opening lot made from the typed figures', async () => {
    const { seed, service } = await reader();
    await seed('Trade', [
      { ...lot('l0', 'pea', JAN, 'buy', '10', '100', '1000.00'), source: 'opening' },
      { ...lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00'), source: 'manual' },
    ]);

    const answer = await service.list('u1', { accountIds: ['pea'], limit: 60 });

    expect(
      answer.months.flatMap((m) => m.movements.map((r) => [r.id, asKind(r, 'lot').opening])),
    ).toEqual([
      ['l1', false],
      ['l0', true],
    ]);
  });

  it('serves only what the perimeter carries, with no rule about what it may carry', async () => {
    const { seed, service } = await reader();
    await seed('Transaction', [cash('t1', 'checking', FEB_20, '-95.00', 'Facture Volt de France')]);
    await seed('Trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00')]);

    const onlyCash = await service.list('u1', { accountIds: ['checking'], limit: 60 });
    const onlyLots = await service.list('u1', { accountIds: ['pea'], limit: 60 });

    expect(onlyCash.months[0]!.movements.map((m) => m.kind)).toEqual(['transaction']);
    expect(onlyLots.months[0]!.movements.map((m) => m.kind)).toEqual(['lot']);
  });

  it('the months come newest first', async () => {
    const { seed, service } = await reader();
    await seed('Transaction', [
      cash('t1', 'checking', JAN, '10.00', 'Janvier'),
      cash('t2', 'checking', MAR, '10.00', 'Mars'),
      cash('t3', 'checking', FEB_5, '10.00', 'Février'),
    ]);

    const answer = await service.list('u1', { accountIds: ['checking'], limit: 60 });

    expect(answer.months.map((m) => m.month)).toEqual(['2026-03', '2026-02', '2026-01']);
  });

  /**
   * The tie a day carries, and why the identifier has to break it.
   *
   * A day ties on every operation it carries, and a `createMany`, a restore, an import,
   * a seed, ties on `createdAt` as well, so `date, createdAt` still leaves a whole
   * imported month free to come back in whichever order the scan happened to take. The
   * newest N is then not a stable N, and the same perimeter read twice shows two
   * calendars. The third key is arbitrary on purpose: what matters is that it is the same
   * arbitrary answer every time.
   *
   * The rows are seeded in an order the identifier does not give, so a walk that stops at
   * the first two keys keeps the order they were written in and this case sees it.
   */
  it('breaks a tie on the identifier, so the same month reads the same way twice', async () => {
    const { seed, service } = await reader();
    await seed('Transaction', [
      cash('t-c', 'checking', FEB_5, '10.00', 'Trois'),
      cash('t-a', 'checking', FEB_5, '10.00', 'Un'),
      cash('t-b', 'checking', FEB_5, '10.00', 'Deux'),
    ]);

    const answer = await service.list('u1', { accountIds: ['checking'], limit: 60 });

    expect(answer.months[0]!.movements.map(labelOf)).toEqual(['Trois', 'Deux', 'Un']);
  });

  it('an empty perimeter is a question with no movement, not an error', async () => {
    const { service } = await reader();
    await expect(service.list('u1', { accountIds: [], limit: 60 })).resolves.toEqual({
      months: [],
      total: 0,
    });
  });

  it("carries each row's account, because a category mixes several", async () => {
    const { seed, service } = await reader();
    await seed('Transaction', [cash('t1', 'checking', FEB_20, '10.00', 'Ici')]);
    await seed('Trade', [lot('l1', 'pea', FEB_5, 'buy', '1', '100', '100.00')]);

    const answer = await service.list('u1', { accountIds: ['checking', 'pea'], limit: 60 });

    expect(answer.months[0]!.movements.map((m) => m.accountName)).toEqual([
      'Compte courant',
      'PEA',
    ]);
  });
});

describe('tenant isolation holds on both tables', () => {
  it('an identifier borrowed from another reader brings back nothing', async () => {
    const { seed, service } = await reader();
    await seed('Transaction', [cash('t1', 'theirs', FEB_20, '2600.00', 'Leur salaire')]);
    await seed('Trade', [lot('l1', 'theirs', FEB_5, 'buy', '5', '100', '500.00')]);

    const answer = await service.list('u1', { accountIds: ['theirs'], limit: 60 });

    expect(answer).toEqual({ months: [], total: 0 });
  });

  it("a perimeter mixing the two serves only the reader's own", async () => {
    const { seed, service } = await reader();
    await seed('Transaction', [
      cash('t1', 'checking', FEB_20, '10.00', 'À moi'),
      cash('t2', 'theirs', FEB_20, '99.00', 'À eux'),
    ]);

    const answer = await service.list('u1', { accountIds: ['checking', 'theirs'], limit: 60 });

    expect(answer.months[0]!.movements.map(labelOf)).toEqual(['À moi']);
    expect(answer.total).toBe(1);
  });
});

describe("a month's totals never mix the two natures", () => {
  it("the net is the cash flows', the invested sum the orders'", async () => {
    const { seed, service } = await reader();
    await seed('Transaction', [
      cash('t1', 'checking', FEB_20, '2600.00', 'Salaire'),
      cash('t2', 'checking', FEB_5, '-420.00', 'Courses'),
    ]);
    await seed('Trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00')]);

    const [feb] = (await service.list('u1', { accountIds: ['checking', 'pea'], limit: 60 })).months;

    expect(feb!.cashNet).toBe('2180.00');
    expect(feb!.invested).toBe('500.00');
  });

  it("a sale takes back what the month's buys put in", async () => {
    const { seed, service } = await reader();
    await seed('Trade', [
      lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00'),
      lot('l2', 'pea', FEB_20, 'sell', '2', '110', '220.00'),
    ]);

    const [feb] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months;

    expect(feb!.invested).toBe('280.00');
    // No cash flow in that month, so there is no net to print rather than a zero: a zero
    // would read as a month that broke even.
    expect(feb!.cashNet).toBeNull();
  });

  it('a month with no order announces no invested sum', async () => {
    const { seed, service } = await reader();
    await seed('Transaction', [cash('t1', 'checking', FEB_20, '-95.00', 'Facture Volt de France')]);

    const [feb] = (await service.list('u1', { accountIds: ['checking'], limit: 60 })).months;

    expect(feb!.cashNet).toBe('-95.00');
    expect(feb!.invested).toBeNull();
  });

  it('the invested sum keeps the orders of a deleted line, and names their part', async () => {
    const { seed, service } = await reader();
    await seed('Asset', [
      { id: 'gone', userId: 'u1', name: 'Air Solide', kind: 'stock', currency: 'EUR' },
    ]);
    await seed('Trade', [
      lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00'),
      lot('l2', 'pea', FEB_5, 'buy', '5', '104.20', '521.00', 'gone'),
      lot('l3', 'pea', FEB_20, 'sell', '1', '100', '100.00', 'gone'),
    ]);

    const [feb] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months;

    expect(feb!.invested).toBe('921.00');
    expect(feb!.onDeletedLines).toBe('421.00');
  });

  it('a month whose orders are all on a line names no deleted part', async () => {
    const { seed, service } = await reader();
    await seed('Trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00')]);

    const [feb] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months;

    expect(feb!.onDeletedLines).toBeNull();
  });
});

describe("the performance is a buy's and nothing else's", () => {
  /** Two euro closes on the line, the newer one being what a purchase is compared to. */
  const priced = (seed: TestDatabase['seed']) =>
    seed('PriceHistory', [
      { id: 'p1', assetId: 'etf', currency: 'EUR', date: JAN, price: '100' },
      { id: 'p2', assetId: 'etf', currency: 'EUR', date: MAR, price: '120' },
    ]);

  it('a buy is compared to the last known quote, not the first', async () => {
    const { seed, service } = await reader();
    await priced(seed);
    await seed('Trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00')]);

    const [row] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months[0]!
      .movements;

    expect(row!.kind).toBe('lot');
    expect(row!.kind === 'lot' && row!.perfSince).toBe(20);
  });

  it('a sale carries no percentage', async () => {
    const { seed, service } = await reader();
    await priced(seed);
    await seed('Trade', [lot('l1', 'pea', FEB_5, 'sell', '5', '100', '500.00')]);

    const [row] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months[0]!
      .movements;

    expect(row!.kind === 'lot' && row!.side).toBe('sell');
    expect(row!.kind === 'lot' && row!.perfSince).toBeNull();
  });

  it('a cash flow does not carry the question', async () => {
    const { seed, service } = await reader();
    await seed('Transaction', [cash('t1', 'checking', FEB_20, '500.00', 'Versement PEA')]);

    const [row] = (await service.list('u1', { accountIds: ['checking'], limit: 60 })).months[0]!
      .movements;

    // The shape itself says so: a cash row has no such field to leave empty.
    expect(row!.kind).toBe('transaction');
    expect(row).not.toHaveProperty('perfSince');
  });

  it('a line quoted in another currency stays without a performance', async () => {
    const { seed, service } = await reader();
    await seed('PriceHistory', [
      { id: 'p1', assetId: 'usd', currency: 'USD', date: MAR, price: '500' },
    ]);
    await seed('Trade', [lot('l1', 'pea', FEB_5, 'buy', '1', '400', '400.00', 'usd')]);

    const [row] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months[0]!
      .movements;

    expect(row!.kind === 'lot' && row!.perfSince).toBeNull();
  });

  it("a day that is one security's last stays an ordinary day for another", async () => {
    const { seed, service } = await reader();
    await seed('PriceHistory', [
      // The euro line closes later than the other; matching the rows back on the security
      // alone would hand this purchase the other security's price.
      { id: 'p1', assetId: 'etf', currency: 'EUR', date: MAR, price: '120' },
      { id: 'p2', assetId: 'usd', currency: 'EUR', date: JAN, price: '999' },
      { id: 'p3', assetId: 'etf', currency: 'EUR', date: JAN, price: '90' },
    ]);
    await seed('Trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00')]);

    const [row] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months[0]!
      .movements;

    expect(row!.kind === 'lot' && row!.perfSince).toBe(20);
  });
});

describe('every row says where it is corrected', () => {
  it('an order carries the held line that holds it', async () => {
    const { seed, service } = await reader();
    await seed('Trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00')]);

    const [row] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months[0]!
      .movements;

    expect(row!.kind === 'lot' && row!.holdingId).toBe('line-etf');
  });

  it('an order on no line says so rather than pointing elsewhere', async () => {
    const { seed, service } = await reader();
    await seed('Trade', [lot('l1', 'pea', FEB_5, 'buy', '5', '100', '500.00', null)]);

    const [row] = (await service.list('u1', { accountIds: ['pea'], limit: 60 })).months[0]!
      .movements;

    expect(row!.kind === 'lot' && row!.holdingId).toBeNull();
    // Named by what the file carried, since no security answers for it.
    expect(labelOf(row!)).toBe('Titre disparu');
  });

  it('a cash flow carries everything its edit form reads back', async () => {
    const { seed, service } = await reader();
    await seed('Category', [{ id: 'cat', userId: 'u1', name: 'Alimentation', parentId: null }]);
    await seed('Transaction', [
      { ...cash('t1', 'checking', FEB_20, '-42.00', 'Courses'), categoryId: 'cat', note: 'chez X' },
    ]);

    const [row] = (await service.list('u1', { accountIds: ['checking'], limit: 60 })).months[0]!
      .movements;

    expect(row).toMatchObject({
      kind: 'transaction',
      id: 't1',
      date: '2026-02-20',
      amount: '-42',
      label: 'Courses',
      accountId: 'checking',
      categoryId: 'cat',
      categoryName: 'Alimentation',
      note: 'chez X',
      currency: 'EUR',
    });
  });
});

describe('the page is bounded and says so', () => {
  it('keeps the newest of both tables and counts the whole set', async () => {
    const { seed, service } = await reader();
    await seed('Transaction', [
      cash('t1', 'checking', MAR, '10.00', 'Mars'),
      cash('t2', 'checking', JAN, '10.00', 'Janvier'),
    ]);
    await seed('Trade', [
      lot('l1', 'pea', FEB_20, 'buy', '1', '100', '100.00'),
      lot('l2', 'pea', JAN, 'buy', '1', '100', '100.00'),
    ]);

    const answer = await service.list('u1', { accountIds: ['checking', 'pea'], limit: 2 });

    expect(answer.months.flatMap((m) => m.movements).map((m) => m.date)).toEqual([
      '2026-03-10',
      '2026-02-20',
    ]);
    // What the caller needs in order to say the oldest month it drew may be a partial one.
    expect(answer.total).toBe(4);
  });
});

describe('the perimeter read off a URL', () => {
  it('drops the blanks and the repeats', () => {
    expect(perimeterIds('a, b ,,a,')).toEqual(['a', 'b']);
  });

  it('an absent perimeter is an empty perimeter', () => {
    expect(perimeterIds(undefined)).toEqual([]);
    expect(perimeterIds('')).toEqual([]);
  });

  it('caps what a hand-written URL may ask for', () => {
    const many = Array.from({ length: MAX_PERIMETER_ACCOUNTS + 50 }, (_, i) => `a${i}`).join(',');
    expect(perimeterIds(many)).toHaveLength(MAX_PERIMETER_ACCOUNTS);
  });
});

/**
 * A checking account's balance step repeats the operations listed under it, so only the
 * part they do not explain is a step of its own.
 */
describe('a step is only what the account operations do not explain', () => {
  it('subtracts the operations between the two balance days', async () => {
    const { seed, service } = await reader();
    await seed('ManualBalance', [
      balance('b1', 'checking', JAN, '1000.00'),
      balance('b2', 'checking', FEB_20, '1130.00'),
    ]);
    await seed('Transaction', [
      // On the opening day: already in the first balance.
      cash('t0', 'checking', JAN, '-60.00', 'Loyer'),
      cash('t1', 'checking', FEB_5, '200.00', 'Salaire'),
      cash('t2', 'checking', FEB_20, '-95.00', 'Courses'),
    ]);

    const answer = await service.list('u1', { accountIds: ['checking'], limit: 60 });
    const steps = answer.months.flatMap((m) => m.movements.filter((r) => r.kind === 'balance'));

    expect(steps).toHaveLength(1);
    // 130 moved, 105 of it by the two listed operations.
    expect(asKind(steps[0]!, 'balance')).toMatchObject({
      amount: '25.00',
      explained: '105.00',
      qualifiable: false,
    });
  });

  it('still asks about the remainder on an account whose return is read from its steps', async () => {
    const { seed, service } = await reader();
    await seed('ManualBalance', [
      balance('b1', 'pea', JAN, '1000.00'),
      balance('b2', 'pea', FEB_20, '1130.00'),
    ]);
    await seed('Transaction', [cash('t1', 'pea', FEB_5, '100.00', 'Versement')]);

    const answer = await service.list('u1', { accountIds: ['pea'], limit: 60 });
    const [step] = answer.months.flatMap((m) => m.movements.filter((r) => r.kind === 'balance'));

    expect(asKind(step!, 'balance')).toMatchObject({
      amount: '30.00',
      explained: '100.00',
      qualifiable: true,
    });
  });

  it('drops a step the operations explain entirely, and counts what is left', async () => {
    const { seed, service } = await reader();
    await seed('ManualBalance', [
      balance('b1', 'checking', JAN, '1000.00'),
      balance('b2', 'checking', FEB_20, '1100.00'),
    ]);
    await seed('Transaction', [cash('t1', 'checking', FEB_5, '100.00', 'Salaire')]);

    const answer = await service.list('u1', { accountIds: ['checking'], limit: 60 });

    expect(answer.months.flatMap((m) => m.movements).map((r) => r.kind)).toEqual(['transaction']);
    expect(answer.total).toBe(1);
  });

  it('keeps the whole step of an account that holds no operation', async () => {
    const { seed, service } = await reader();
    await seed('ManualBalance', [
      balance('b1', 'livret', JAN, '7500.00'),
      balance('b2', 'livret', FEB_20, '8000.00'),
    ]);
    await seed('Transaction', [cash('t1', 'checking', FEB_5, '100.00', 'Salaire')]);

    const answer = await service.list('u1', { accountIds: ['livret', 'checking'], limit: 60 });
    const [step] = answer.months.flatMap((m) => m.movements.filter((r) => r.kind === 'balance'));

    expect(asKind(step!, 'balance')).toMatchObject({
      amount: '500.00',
      explained: null,
      qualifiable: true,
    });
  });
});

/** The tab asks the server, with the filters of the operations ledger. */
describe('movements are searched and filtered by the server', () => {
  async function filed() {
    const world = await reader();
    await world.seed('Category', [
      { id: 'food', userId: 'u1', name: 'Alimentation', parentId: null },
    ]);
    await world.seed('Transaction', [
      { ...cash('t1', 'checking', FEB_5, '-42.00', 'Carrefour Market'), categoryId: 'food' },
      cash('t2', 'checking', FEB_20, '1500.00', 'Salaire'),
      cash('t3', 'checking', JAN, '-12.00', 'Café'),
    ]);
    await world.seed('Trade', [
      lot('l1', 'checking', FEB_20, 'buy', '1', '100', '100.00', 'etf'),
      lot('l2', 'checking', MAR, 'sell', '1', '110', '110.00', 'etf'),
    ]);
    await world.seed('ManualBalance', [
      balance('b1', 'livret', JAN, '100.00'),
      balance('b2', 'livret', FEB_20, '150.00'),
    ]);
    return world;
  }
  const perimeter = ['checking', 'livret'];
  const idsOf = async (
    service: MovementsService,
    filters: Parameters<MovementsService['list']>[1]['filters'],
  ) => {
    const answer = await service.list('u1', { accountIds: perimeter, limit: 60, filters });
    return {
      ids: answer.months.flatMap((m) => m.movements.map((r) => r.id)).sort(),
      total: answer.total,
      months: answer.months,
    };
  };

  it('a text search matches cash flows and orders, folded, and leaves steps out', async () => {
    const { service } = await filed();
    expect((await idsOf(service, { q: 'CAFE' })).ids).toEqual(['t3']);
    expect((await idsOf(service, { q: 'msci' })).ids).toEqual(['l1', 'l2']);
  });

  it('a category filter keeps cash flows only', async () => {
    const { service } = await filed();
    expect(await idsOf(service, { categoryId: 'food' })).toMatchObject({ ids: ['t1'], total: 1 });
    expect((await idsOf(service, { uncategorized: true })).ids).toEqual(['t2', 't3']);
  });

  it('a period cuts all three kinds and the month nets follow it', async () => {
    const { service } = await filed();
    const { ids, total, months } = await idsOf(service, { from: '2026-02-01', to: '2026-02-28' });
    expect(ids).toEqual(['b2', 'l1', 't1', 't2']);
    expect(total).toBe(4);
    expect(months).toHaveLength(1);
    expect(months[0]).toMatchObject({ month: '2026-02', cashNet: '1458.00', invested: '100.00' });
  });

  it('a direction reads purchases as money out, sales as money in, steps by sign', async () => {
    const { service } = await filed();
    expect((await idsOf(service, { direction: 'out' })).ids).toEqual(['l1', 't1', 't3']);
    expect((await idsOf(service, { direction: 'in' })).ids).toEqual(['b2', 'l2', 't2']);
  });

  it('refuses a reversed period and two category readings at once', async () => {
    const { service } = await filed();
    await expect(idsOf(service, { from: '2026-03-01', to: '2026-02-01' })).rejects.toThrow();
    await expect(idsOf(service, { categoryId: 'food', uncategorized: true })).rejects.toThrow();
  });
});
