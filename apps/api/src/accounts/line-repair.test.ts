import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { BigNumber } from '@prisma/orm-postgres/runtime';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';
import { PatchBalanceDto, PatchHoldingDto } from './dto';

/**
 * Repairing a line already entered: a held quantity, an amount invested, fees, a TER,
 * the declaration that the line is worth nothing, the day it entered the portfolio, and
 * a manual balance's amount or date. Six fields on the line, two on the balance.
 *
 * The isolation of these five routes is proved in tenant-isolation.test.ts, which is
 * where every route carrying an identifier is exercised as the wrong reader. What is
 * proved here is the other half: that the correction lands on the right column, that an
 * absent key leaves the rest alone, that a null clears, that no amount travels through a
 * float, and that the two ways of destroying something by accident (a quantity of zero,
 * a date already taken) are refused rather than absorbed.
 */

const USER = 'user-1';
/** The day these lines were created, which is where their rebuilt history begins. */
const CREATED = new Date('2025-03-04T00:00:00.000Z');
/** The day of the older of the two dated balances below. */
const JAN = new Date('2026-01-31T00:00:00.000Z');

async function world() {
  const db = await emptyDatabase();
  await db.seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await db.seed('Account', [
    { id: 'acc-pea', userId: USER, name: 'PEA', type: 'pea', currency: 'EUR' },
    { id: 'acc-cto', userId: USER, name: 'CTO', type: 'cto', currency: 'EUR' },
    { id: 'acc-livret', userId: USER, name: 'Livret A', type: 'savings', currency: 'EUR' },
  ]);
  await db.seed('Asset', [
    { id: 'asset-cw8', userId: USER, name: 'MSCI World', kind: 'etf', ticker: 'CW8.PA', ter: 0.38 },
    { id: 'asset-btc', userId: USER, name: 'BTC', kind: 'crypto', ticker: 'BTC', ter: null },
  ]);
  await db.seed('Holding', [
    {
      id: 'hold-pea',
      accountId: 'acc-pea',
      assetId: 'asset-cw8',
      quantity: '10',
      costBasis: '4000.00',
      feesTotal: '12.50',
      entryDate: null,
      createdAt: CREATED,
    },
    // The same fund held on a second account: the TER belongs to the fund, not the line.
    {
      id: 'hold-cto',
      accountId: 'acc-cto',
      assetId: 'asset-cw8',
      quantity: '3',
      costBasis: '1200.00',
      feesTotal: null,
      entryDate: null,
      createdAt: CREATED,
    },
    {
      id: 'hold-btc',
      accountId: 'acc-cto',
      assetId: 'asset-btc',
      quantity: '0.5',
      costBasis: '15000.00',
      feesTotal: null,
      entryDate: null,
      createdAt: CREATED,
    },
  ]);
  await db.seed('Trade', [
    {
      id: 'trade-1',
      userId: USER,
      accountId: 'acc-pea',
      assetId: 'asset-cw8',
      date: new Date('2025-03-04'),
      side: 'buy',
      quantity: '10',
      unitPrice: '400',
      amount: '4000',
      currency: 'EUR',
    },
  ]);
  // Two dated quotes on the bitcoin line, which is held on one account and one only:
  // it is the security whose last holding can really go.
  await db.seed('PriceHistory', [
    {
      id: 'px-btc-jan',
      assetId: 'asset-btc',
      date: new Date('2026-01-02T00:00:00.000Z'),
      price: '52000',
      currency: 'EUR',
    },
    {
      id: 'px-btc-feb',
      assetId: 'asset-btc',
      date: new Date('2026-02-02T00:00:00.000Z'),
      price: '58000',
      currency: 'EUR',
    },
  ]);
  await db.seed('ManualBalance', [
    {
      id: 'bal-jan',
      accountId: 'acc-livret',
      date: new Date('2026-01-31T00:00:00.000Z'),
      balance: '12000.00',
      currency: 'EUR',
    },
    {
      id: 'bal-feb',
      accountId: 'acc-livret',
      date: new Date('2026-02-28T00:00:00.000Z'),
      balance: '12500.00',
      currency: 'EUR',
    },
  ]);
  return db;
}

const me = { id: USER } as never;
const unreachable = null as never;

/** The controller, plus the snapshot service it is expected to re-run. */
function controller(db: TestDatabase) {
  const service = new AccountsService(
    db.db,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
  );
  const snapshots = { runForUser: vi.fn(), backfillForUser: vi.fn(), rewriteFrom: vi.fn() };
  const valuation = { computeForUser: vi.fn() };
  return {
    api: new AccountsController(service, unreachable, valuation as never, snapshots as never),
    snapshots,
  };
}

/** Every decimal column as its digits, the way a reader compares figures. */
function plain<T extends object>(row: T): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, v instanceof BigNumber ? v.toFixed() : v]),
  );
}

const holding = async (db: TestDatabase, id: string) =>
  plain((await db.db.orm.public.Holding.where({ id }).first())!);
const balance = async (db: TestDatabase, id: string) =>
  plain((await db.db.orm.public.ManualBalance.where({ id }).first())!);
const fundTer = async (db: TestDatabase) =>
  plain((await db.db.orm.public.Asset.where({ id: 'asset-cw8' }).first())!).ter;
/** The ids a table holds, sorted: rows have no order of their own. */
const ids = async (
  db: TestDatabase,
  table: 'Account' | 'Asset' | 'Holding' | 'ManualBalance' | 'Trade',
) => (await db.sql<{ id: string }>(`SELECT id FROM "${table}" ORDER BY id`)).map((r) => r.id);

describe('Repairing a held line', () => {
  // On the CTO line, which carries no dated lot. A quantity typed on a line that does is
  // refused: the lots are what such a line is held in, and the toggle between the two has
  // its own file (lot-quantity.test.ts).
  it('corrects a quantity without touching the rest of the line', async () => {
    const db = await world();
    await controller(db).api.patchHolding(me, 'acc-cto', 'hold-cto', { quantity: '12' });
    expect(await holding(db, 'hold-cto')).toMatchObject({
      quantity: '12',
      costBasis: '1200',
      feesTotal: null,
    });
  });

  it('keeps the eighteen decimals of a crypto quantity, without going through a float', async () => {
    const db = await world();
    // 0.123456789012345678 is not representable as a double: a Number() anywhere on this
    // path would hand the column 0.12345678901234568 and lose the last three digits.
    const exact = '0.123456789012345678';
    await controller(db).api.patchHolding(me, 'acc-cto', 'hold-btc', { quantity: exact });
    expect((await holding(db, 'hold-btc')).quantity).toBe(exact);
  });

  // On the CTO line again: the amount invested follows the same rule as the quantity, so a
  // line carrying a lot does not take one by hand either (lot-quantity.test.ts).
  it('corrects a cost basis and fees, and clears them on a null', async () => {
    const db = await world();
    const { api } = controller(db);
    await api.patchHolding(me, 'acc-cto', 'hold-cto', { costBasis: '4321.99', feesTotal: '30.00' });
    expect(await holding(db, 'hold-cto')).toMatchObject({ costBasis: '4321.99', feesTotal: '30' });
    await api.patchHolding(me, 'acc-cto', 'hold-cto', { costBasis: null, feesTotal: null });
    expect(await holding(db, 'hold-cto')).toMatchObject({ costBasis: null, feesTotal: null });
    // Clearing the cost basis is not clearing the line.
    expect((await holding(db, 'hold-cto')).quantity).toBe('3');
  });

  it('writes the TER onto the fund, so onto both lines holding it', async () => {
    const db = await world();
    await controller(db).api.patchHolding(me, 'acc-pea', 'hold-pea', { ter: '0.2' });
    expect(await fundTer(db)).toBe('0.2');
    // Neither line carries a TER of its own, so both now read the corrected one.
    expect((await holding(db, 'hold-pea')).ter).toBeUndefined();
    expect((await holding(db, 'hold-cto')).ter).toBeUndefined();
  });

  it('clears the TER on a null', async () => {
    const db = await world();
    await controller(db).api.patchHolding(me, 'acc-pea', 'hold-pea', { ter: null });
    expect(await fundTer(db)).toBeNull();
  });

  // The docblock of `updateHolding` counts the columns a null empties, and the count is
  // what rots: the route grew `worthless` and `entryDate` after that sentence was
  // written, and it still said three. Four are emptied, and they are emptied here in a
  // single body, TER included even though it lands on the asset and not on the line.
  it('clears the four clearable columns in one body, and not one more', async () => {
    const db = await world();
    const { api } = controller(db);
    await api.patchHolding(me, 'acc-cto', 'hold-cto', { entryDate: '2024-06-01', ter: '0.25' });
    expect((await holding(db, 'hold-cto')).entryDate).toEqual(new Date('2024-06-01T00:00:00.000Z'));
    await api.patchHolding(me, 'acc-cto', 'hold-cto', {
      costBasis: null,
      feesTotal: null,
      ter: null,
      entryDate: null,
    });
    expect(await holding(db, 'hold-cto')).toMatchObject({
      costBasis: null,
      feesTotal: null,
      entryDate: null,
    });
    expect(await fundTer(db)).toBeNull();
    // The two the same body cannot empty: the quantity stands, and the line is not
    // declared dead by a correction that never mentioned the declaration.
    expect((await holding(db, 'hold-cto')).quantity).toBe('3');
    expect((await holding(db, 'hold-cto')).worthlessAt ?? null).toBeNull();
  });

  // A null on `worthless` is not a fifth erasable column: the validator lets it through,
  // and the service reads only `true` and `false`, so it lands exactly like an absent
  // key. Pinned because the corrected docblock says so, and because the day somebody
  // makes it clear the declaration this test is the one that has to be rewritten first.
  it('leaves the worthless declaration intact on a null', async () => {
    const db = await world();
    const { api } = controller(db);
    await api.patchHolding(me, 'acc-pea', 'hold-pea', { worthless: true });
    const declared = (await holding(db, 'hold-pea')).worthlessAt as Date;
    expect(declared).toBeInstanceOf(Date);
    expect(await refusedFields(PatchHoldingDto, { worthless: null })).toEqual([]);
    await api.patchHolding(me, 'acc-pea', 'hold-pea', { worthless: null as never });
    expect((await holding(db, 'hold-pea')).worthlessAt).toEqual(declared);
    // `false` is what takes it back, and it is the only thing that does.
    await api.patchHolding(me, 'acc-pea', 'hold-pea', { worthless: false });
    expect((await holding(db, 'hold-pea')).worthlessAt).toBeNull();
  });

  it('refuses a quantity of zero and writes nothing at all', async () => {
    const db = await world();
    await expect(
      controller(db).api.patchHolding(me, 'acc-pea', 'hold-pea', {
        quantity: '0',
        costBasis: '1.00',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    // The refusal comes before the writes, TER included: nothing half-applied.
    expect(await holding(db, 'hold-pea')).toMatchObject({ quantity: '10', costBasis: '4000' });
  });

  it('deletes a line, keeps its asset and its orders', async () => {
    const db = await world();
    const res = await controller(db).api.removeHolding(me, 'acc-pea', 'hold-pea');
    expect(res).toEqual({ ok: true });
    expect(await ids(db, 'Holding')).toEqual(['hold-btc', 'hold-cto']);
    // The asset stays: the CTO still holds it, it carries the price history, and the
    // dated lots keep the realised gain of the line that was deleted.
    expect(await ids(db, 'Asset')).toContain('asset-cw8');
    expect(await ids(db, 'Trade')).toHaveLength(1);
  });

  it('keeps the security and its curve when the last line holding it goes', async () => {
    // The decision, held here rather than described: nothing is deleted when nobody holds
    // a security any more. A line sold and bought back comes back free, with its curve
    // intact. The accepted cost is that `PriceHistory` grows without a bound.
    const db = await world();
    await controller(db).api.removeHolding(me, 'acc-cto', 'hold-btc');

    expect(await ids(db, 'Holding')).toEqual(['hold-cto', 'hold-pea']);
    expect(await db.db.orm.public.Holding.where({ assetId: 'asset-btc' }).all()).toEqual([]);
    // Nobody holds it any more, and yet:
    expect(await ids(db, 'Asset')).toContain('asset-btc');
    expect(await db.db.orm.public.PriceHistory.where({ assetId: 'asset-btc' }).all()).toHaveLength(
      2,
    );
  });

  it('keeps the security and its curve when the whole account goes', async () => {
    const db = await world();
    await controller(db).api.remove(me, 'acc-cto');

    expect(await ids(db, 'Account')).toEqual(['acc-livret', 'acc-pea']);
    expect(await ids(db, 'Asset')).toEqual(['asset-btc', 'asset-cw8']);
    expect(await db.db.orm.public.PriceHistory.all()).toHaveLength(2);
  });

  it('refuses an unknown line rather than answering a success', async () => {
    const db = await world();
    const { api } = controller(db);
    await expect(api.removeHolding(me, 'acc-pea', 'hold-inexistante')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      api.patchHolding(me, 'acc-pea', 'hold-inexistante', { quantity: '1' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses a line belonging to another account of the same reader', async () => {
    const db = await world();
    // Both identifiers of the path are read, so the CTO's bitcoin line cannot be
    // addressed through the PEA. Reading only the line's owner would accept it, and the
    // path would then name an account the line is not on.
    await expect(
      controller(db).api.patchHolding(me, 'acc-pea', 'hold-btc', { quantity: '9' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      controller(db).api.removeHolding(me, 'acc-pea', 'hold-btc'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect((await holding(db, 'hold-btc')).quantity).toBe('0.5');
  });

  it("takes the day's snapshot again after each correction", async () => {
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.patchHolding(me, 'acc-cto', 'hold-cto', { quantity: '11' });
    expect(snapshots.runForUser).toHaveBeenCalledTimes(1);
    await api.removeHolding(me, 'acc-pea', 'hold-pea');
    expect(snapshots.runForUser).toHaveBeenCalledTimes(2);
  });

  /**
   * And rewrites what came after. Taking the point of the day is not enough: the value
   * of a held line was written into every stored point since the line existed, so a
   * quantity typed with one zero too many stays in the curve until it is corrected
   * here and nowhere else.
   */
  it('rewrites the history from the start of the line, not only the day', async () => {
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.patchHolding(me, 'acc-cto', 'hold-cto', { quantity: '11' });
    expect(snapshots.rewriteFrom).toHaveBeenCalledWith(USER, CREATED);
    await api.removeHolding(me, 'acc-pea', 'hold-pea');
    expect(snapshots.rewriteFrom).toHaveBeenLastCalledWith(USER, CREATED);
  });

  it('goes back to the older of the two dates when the entry date moves back', async () => {
    // Declaring an older entry date reaches days the line was never drawn on, so the
    // rewrite starts at the new date and not at the one the line had before.
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.patchHolding(me, 'acc-pea', 'hold-pea', { entryDate: '2015-03-15' });
    expect(snapshots.rewriteFrom).toHaveBeenCalledWith(USER, new Date('2015-03-15T00:00:00.000Z'));
  });

  it('goes back to the former date when the entry date moves forward', async () => {
    // The other direction: the days between the old start and the new one have to stop
    // counting the line, so they are stale too and the rewrite has to reach them.
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.patchHolding(me, 'acc-pea', 'hold-pea', { entryDate: '2024-01-02' });
    await api.patchHolding(me, 'acc-pea', 'hold-pea', { entryDate: '2026-05-01' });
    expect(snapshots.rewriteFrom).toHaveBeenLastCalledWith(
      USER,
      new Date('2024-01-02T00:00:00.000Z'),
    );
  });
});

describe('Deleting an order its line left behind', () => {
  it('deletes it once the line is gone, and rewrites the history from its day', async () => {
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.removeHolding(me, 'acc-pea', 'hold-pea');

    expect(await api.removeOrphanLot(me, 'acc-pea', 'trade-1')).toEqual({ ok: true });
    expect(await ids(db, 'Trade')).toHaveLength(0);
    expect(snapshots.rewriteFrom).toHaveBeenLastCalledWith(
      USER,
      new Date('2025-03-04T00:00:00.000Z'),
    );
  });

  it('refuses an order still on a line, which is deleted through the line', async () => {
    const db = await world();
    await expect(
      controller(db).api.removeOrphanLot(me, 'acc-pea', 'trade-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await ids(db, 'Trade')).toHaveLength(1);
  });

  it('refuses an order addressed through another account of the same reader', async () => {
    const db = await world();
    const { api } = controller(db);
    await api.removeHolding(me, 'acc-pea', 'hold-pea');
    await expect(api.removeOrphanLot(me, 'acc-cto', 'trade-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(await ids(db, 'Trade')).toHaveLength(1);
  });
});

describe('Repairing a stated balance', () => {
  it('serves the history newest first', async () => {
    const db = await world();
    const rows = await controller(db).api.listBalances(me, 'acc-livret');
    expect(rows.map((r: { id: string }) => r.id)).toEqual(['bal-feb', 'bal-jan']);
  });

  it('corrects an amount without touching the date', async () => {
    const db = await world();
    await controller(db).api.patchBalance(me, 'acc-livret', 'bal-jan', { balance: '12345.67' });
    expect((await balance(db, 'bal-jan')).balance).toBe('12345.67');
    expect(((await balance(db, 'bal-jan')).date as Date).toISOString()).toBe(
      '2026-01-31T00:00:00.000Z',
    );
  });

  it('corrects a mistyped date, brought back to the start of the UTC day', async () => {
    const db = await world();
    await controller(db).api.patchBalance(me, 'acc-livret', 'bal-jan', { date: '2026-01-15' });
    expect(((await balance(db, 'bal-jan')).date as Date).toISOString()).toBe(
      '2026-01-15T00:00:00.000Z',
    );
    expect((await balance(db, 'bal-jan')).balance).toBe('12000');
  });

  it('refuses to move a balance onto a day already taken, and loses neither', async () => {
    const db = await world();
    await expect(
      controller(db).api.patchBalance(me, 'acc-livret', 'bal-jan', { date: '2026-02-28' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect((await balance(db, 'bal-jan')).balance).toBe('12000');
    expect((await balance(db, 'bal-feb')).balance).toBe('12500');
    expect(((await balance(db, 'bal-jan')).date as Date).toISOString()).toBe(
      '2026-01-31T00:00:00.000Z',
    );
  });

  it('accepts an unchanged date, which is no conflict with itself', async () => {
    const db = await world();
    await controller(db).api.patchBalance(me, 'acc-livret', 'bal-jan', {
      date: '2026-01-31',
      balance: '11000.00',
    });
    expect((await balance(db, 'bal-jan')).balance).toBe('11000');
  });

  it('deletes a balance and leaves the rest of the history', async () => {
    const db = await world();
    const res = await controller(db).api.removeBalance(me, 'acc-livret', 'bal-feb');
    expect(res).toEqual({ ok: true });
    expect(await ids(db, 'ManualBalance')).toEqual(['bal-jan']);
  });

  it('refuses an unknown balance rather than answering a success', async () => {
    const db = await world();
    const { api } = controller(db);
    await expect(api.removeBalance(me, 'acc-livret', 'bal-inexistant')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      api.patchBalance(me, 'acc-livret', 'bal-inexistant', { balance: '1.00' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses a balance belonging to another account of the same reader', async () => {
    const db = await world();
    // Both identifiers are read, so a balance of the Livret cannot be addressed through
    // the PEA: the path would name a history the row is not in.
    await expect(
      controller(db).api.patchBalance(me, 'acc-pea', 'bal-jan', { balance: '1.00' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect((await balance(db, 'bal-jan')).balance).toBe('12000');
  });

  it("takes the day's snapshot again after each correction", async () => {
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.patchBalance(me, 'acc-livret', 'bal-jan', { balance: '1.00' });
    expect(snapshots.runForUser).toHaveBeenCalledTimes(1);
    await api.removeBalance(me, 'acc-livret', 'bal-jan');
    expect(snapshots.runForUser).toHaveBeenCalledTimes(2);
  });

  /**
   * What the reader says about a step, and the recomputation it does not trigger.
   *
   * The route stores what the step from the previous balance to this one was made of. It
   * moves no figure, so every stored point still rests on the balances it was computed
   * from, and rewriting the history would be seconds of work to land on the same numbers.
   * The movements list offers this as one click per step; those seconds are what the
   * assertion below keeps out of it.
   */
  it('records what a step was without recomputing anything', async () => {
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.patchBalance(me, 'acc-livret', 'bal-feb', { changeKind: 'earnings' });
    expect((await balance(db, 'bal-feb')).changeKind).toBe('earnings');
    expect((await balance(db, 'bal-feb')).balance).toBe('12500');
    expect(snapshots.rewriteFrom).not.toHaveBeenCalled();
    expect(snapshots.runForUser).not.toHaveBeenCalled();
  });

  it('takes back a qualification given by mistake', async () => {
    const db = await world();
    const { api } = controller(db);
    await api.patchBalance(me, 'acc-livret', 'bal-feb', { changeKind: 'transfer' });
    await api.patchBalance(me, 'acc-livret', 'bal-feb', { changeKind: null });
    expect((await balance(db, 'bal-feb')).changeKind).toBe(null);
  });

  it('recomputes when a qualification comes with an amount', async () => {
    // The two travel together on one call: a figure moved is a figure moved, whatever
    // else the same body said.
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.patchBalance(me, 'acc-livret', 'bal-feb', {
      balance: '12600.00',
      changeKind: 'earnings',
    });
    expect(snapshots.rewriteFrom).toHaveBeenCalledTimes(1);
    expect(snapshots.runForUser).toHaveBeenCalledTimes(1);
  });

  /**
   * The case the decision is named after: a balance is a step that lasts until the next
   * one, so a figure corrected on 31 January was used by every point taken since, and
   * the curve kept the error the reader believes they have just erased.
   */
  it('rewrites the history from the date of the corrected balance', async () => {
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.patchBalance(me, 'acc-livret', 'bal-jan', { balance: '9000.00' });
    expect(snapshots.rewriteFrom).toHaveBeenCalledWith(USER, JAN);
  });

  it('takes the older of the two dates when the balance changes day', async () => {
    // Moving a balance makes both days stale: the one it left, which no longer carries
    // it, and the one it lands on. The earlier of the two is where the rewrite starts.
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.patchBalance(me, 'acc-livret', 'bal-feb', { date: '2026-01-15' });
    expect(snapshots.rewriteFrom).toHaveBeenCalledWith(USER, new Date('2026-01-15T00:00:00.000Z'));
  });

  it('still goes back to the date left behind when the balance moves forward', async () => {
    // The other direction, and the one taking the corrected row's own date alone gets
    // wrong: the days between the day it left and the day it lands on no longer carry
    // it either, so they are stale and the rewrite has to reach them.
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.patchBalance(me, 'acc-livret', 'bal-jan', { date: '2026-03-15' });
    expect(snapshots.rewriteFrom).toHaveBeenCalledWith(USER, JAN);
  });

  it('rewrites from the date of the deleted balance', async () => {
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.removeBalance(me, 'acc-livret', 'bal-jan');
    expect(snapshots.rewriteFrom).toHaveBeenCalledWith(USER, JAN);
  });

  /**
   * The same rule on the route that *states* a balance, which had it neither.
   *
   * A balance stated for a past day is a step that lasts until the next one, so it is
   * owed by every point taken since, and the walk that rebuilds the history never
   * overwrites a point that was taken live ("Don't overwrite real snapshots"). So
   * `runForUser` alone took today's point and left every stored day between the stated
   * one and today resting on the figure that came before it, for ever. Measured on a real
   * history: a current account fell 2 473,83 EUR on a day nobody moved money, and stayed
   * there for twenty-one stored points, while the reader's own figure said otherwise.
   *
   * It is the same defect the two routes above were given `rewriteFrom` for, and the
   * per-account bands of a category are what made it visible: they are valued from the
   * balances, so they contradicted the total drawn over them.
   */
  it('rewrites the history from the day of the balance just entered', async () => {
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.addBalance(me, 'acc-livret', { balance: '13000.00', date: '2026-01-31' });
    expect(snapshots.rewriteFrom).toHaveBeenCalledWith(USER, JAN);
    expect(snapshots.runForUser).toHaveBeenCalledTimes(1);
  });

  it('rewrites from today when the balance names no day', async () => {
    // No date is "as of now", and rewriting from today costs the one point today: the
    // route stays as cheap as it was for the gesture it is mostly used for.
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.addBalance(me, 'acc-livret', { balance: '13000.00' });
    const from = snapshots.rewriteFrom.mock.calls[0]![1] as Date;
    expect(from.toISOString().slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
  });
});

/**
 * What the two forms refuse before the service ever runs, through the pipeline the
 * server actually installs (whitelist + forbidNonWhitelisted + transform).
 */
async function refusedFields(cls: object, payload: object): Promise<string[]> {
  const errors = await validate(plainToInstance(cls as never, payload), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return errors.map((e) => e.property).sort();
}

describe('The shape the two forms accept', () => {
  it('refuses a negative quantity, one written with a comma, or one sent as a number', async () => {
    expect(await refusedFields(PatchHoldingDto, { quantity: '-3' })).toEqual(['quantity']);
    expect(await refusedFields(PatchHoldingDto, { quantity: '1,5' })).toEqual(['quantity']);
    // A JSON number is refused on purpose: accepting it would put a float back on the
    // path this route exists to keep clear of one.
    expect(await refusedFields(PatchHoldingDto, { quantity: 12 })).toEqual(['quantity']);
  });

  it('refuses a signed cost basis and fees with three decimals', async () => {
    expect(await refusedFields(PatchHoldingDto, { costBasis: '-1.00' })).toEqual(['costBasis']);
    expect(await refusedFields(PatchHoldingDto, { feesTotal: '1.005' })).toEqual(['feesTotal']);
  });

  it('refuses a TER above a hundred and keeps four decimals of one', async () => {
    expect(await refusedFields(PatchHoldingDto, { ter: '101' })).toEqual(['ter']);
    expect(await refusedFields(PatchHoldingDto, { ter: '0.12345' })).toEqual(['ter']);
    expect(await refusedFields(PatchHoldingDto, { ter: '0.1234' })).toEqual([]);
    expect(await refusedFields(PatchHoldingDto, { ter: '100' })).toEqual([]);
  });

  it('accepts a null on the four clearable columns, and nothing else', async () => {
    expect(
      await refusedFields(PatchHoldingDto, {
        costBasis: null,
        feesTotal: null,
        ter: null,
        entryDate: null,
      }),
    ).toEqual([]);
    expect(await refusedFields(PatchHoldingDto, { assetId: 'asset-autre' })).toEqual(['assetId']);
  });

  // `quantity` is the one field of this form that cannot be emptied, and a null used to
  // slip past the validator (`@IsOptional` ignores every rule on a null) and reach
  // `new Decimal(null)` in the service, which threw and answered 500. A body that names
  // a column and hands it nothing is a bad request, and now reads as one.
  it('refuses a null on the quantity, which is not a clearable column', async () => {
    expect(await refusedFields(PatchHoldingDto, { quantity: null })).toEqual(['quantity']);
    expect(await refusedFields(PatchHoldingDto, { quantity: '2.5' })).toEqual([]);
    expect(await refusedFields(PatchHoldingDto, {})).toEqual([]);
  });

  // Through the pipe the server actually installs, because that is where the answer's
  // status is decided: a refusal here is the 400 the caller reads, and the value never
  // reaches the service, which would throw on it.
  it('answers 400 on that null rather than letting a 500 through', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });
    await expect(
      pipe.transform({ quantity: null }, { type: 'body', metatype: PatchHoldingDto }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform({ quantity: '2.5' }, { type: 'body', metatype: PatchHoldingDto }),
    ).resolves.toEqual({ quantity: '2.5' });
  });

  // The enumeration the docblocks of this route make is a checkable one: with
  // `forbidNonWhitelisted`, the fields the DTO declares ARE the columns the route can
  // reach, and every other key comes back 400 by name rather than being ignored. So one
  // body carrying every column of a Holding, plus the fund's TER, splits into exactly
  // the six that are reachable and the rest. A seventh field joining the DTO drops out
  // of the refused list and fails this; one of the six leaving joins it and fails it
  // too. Either way the sentences above the route are corrected at the same time.
  it('joins six fields on one line, and not one more', async () => {
    const refused = await refusedFields(PatchHoldingDto, {
      // The six the route reaches, each with a value its own validator accepts, so
      // anything landing in `refused` is there for being out of reach and nothing else.
      quantity: '10',
      costBasis: '4000.00',
      feesTotal: '12.50',
      ter: '0.38',
      worthless: true,
      entryDate: '2025-03-04',
      // Every other column of the model. `worthlessAt` is the stored form of
      // `worthless`, and the reader never writes the day: it is the server's to record.
      id: 'hold-pea',
      accountId: 'acc-cto',
      assetId: 'asset-btc',
      worthlessAt: CREATED,
      createdAt: CREATED,
      updatedAt: CREATED,
    });
    expect(refused).toEqual([
      'accountId',
      'assetId',
      'createdAt',
      'id',
      'updatedAt',
      'worthlessAt',
    ]);
  });

  it('accepts a negative balance but not an approximate date', async () => {
    expect(await refusedFields(PatchBalanceDto, { balance: '-250.75' })).toEqual([]);
    expect(await refusedFields(PatchBalanceDto, { date: '2026-01' })).toEqual(['date']);
    expect(await refusedFields(PatchBalanceDto, { date: '2026-01-15T10:00:00Z' })).toEqual([
      'date',
    ]);
    expect(await refusedFields(PatchBalanceDto, { date: '2026-01-15' })).toEqual([]);
  });
});

/**
 * A qualification names the step from the balance before: inserting, deleting or moving a
 * balance pairs another one with it, and the old word stayed on a step it never described.
 */
describe('a qualified step whose neighbours change', () => {
  const qualified = async () => {
    const db = await world();
    const { api } = controller(db);
    await api.patchBalance(me, 'acc-livret', 'bal-feb', { changeKind: 'earnings' });
    return { db, api };
  };

  it('loses its word when a balance is inserted before it', async () => {
    const { db, api } = await qualified();
    await api.addBalance(me, 'acc-livret', { balance: '2000.00', date: '2026-02-10' });
    expect((await balance(db, 'bal-feb')).changeKind).toBe(null);
  });

  it('loses its word when the balance before it is deleted or moved past it', async () => {
    const removed = await qualified();
    await removed.api.removeBalance(me, 'acc-livret', 'bal-jan');
    expect((await balance(removed.db, 'bal-feb')).changeKind).toBe(null);

    const moved = await qualified();
    await moved.api.patchBalance(me, 'acc-livret', 'bal-jan', { date: '2026-03-15' });
    expect((await balance(moved.db, 'bal-feb')).changeKind).toBe(null);
  });

  it('keeps it while the same two balances still make the step', async () => {
    const { db, api } = await qualified();
    await api.patchBalance(me, 'acc-livret', 'bal-jan', { balance: '11000.00' });
    await api.patchBalance(me, 'acc-livret', 'bal-jan', { date: '2026-01-20' });
    await api.addBalance(me, 'acc-livret', { balance: '12400.00', date: '2026-02-28' });
    await api.addBalance(me, 'acc-livret', { balance: '13000.00', date: '2026-03-31' });
    expect((await balance(db, 'bal-feb')).changeKind).toBe('earnings');
  });
});

describe('Adding a line', () => {
  it('asks the price sources about that line alone, not every security held', async () => {
    const db = await world();
    await db.seed('Asset', [
      {
        id: 'asset-new',
        userId: USER,
        name: 'Fund',
        kind: 'etf',
        isin: 'IE00TEST0001',
        ticker: null,
      },
    ]);
    const { api, snapshots } = controller(db);
    const line = await api.addHolding(me, 'acc-cto', {
      isin: 'IE00TEST0001',
      quantity: '2',
      ter: 0.2,
    } as never);
    expect(snapshots.backfillForUser).toHaveBeenCalledWith(USER, { lines: { id: line.id } });
  });
});
