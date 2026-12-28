import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { sumAmounts } from '@badlen/shared';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { LOT_WALK } from '../common/lot-quantity';
import { PositionsController } from './positions.controller';
import { PositionsService } from './positions.service';
import { LotsService } from './lots.service';
import { AccountsService } from '../accounts/accounts.service';

/**
 * Typing the dated lots of a line: adding one, correcting one, deleting one.
 *
 * Without these three routes a lot can only arrive with the demonstration seed or with a
 * restored backup, so a reader who typed their holdings by hand keeps an empty lot table
 * for good and three screens go empty or wrong with it: the realized gain reads unknown,
 * the curve of a line begins at the first price ever stored for the security rather than
 * at the purchase, and the performance page is a grid of dashes with a sentence
 * explaining why.
 *
 * What is proved here is that the writes land on the right columns, that the two ways of
 * writing an impossible lot are refused rather than absorbed, and that the three figures
 * above stop being empty once the lots are on file. The switch between a stated quantity
 * and a deduced one has its own file, lot-quantity.test.ts, because it is a rule rather
 * than a route.
 */

const USER = 'user-1';
/** The day the line was created, which is where its rebuilt history began. */
const CREATED = new Date('2026-01-10T00:00:00.000Z');

/**
 * A line with no typed figures, so the cases about the mechanics of lots read lots alone;
 * the cases about what happens to typed figures pass them (`TYPED_TEN`).
 */
const TYPED_NOTHING = { quantity: '0', costBasis: null };
const TYPED_TEN = { quantity: '10', costBasis: '4000.00' };

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

async function world(typed: { quantity: string; costBasis: string | null } = TYPED_NOTHING) {
  const t = await emptyDatabase();
  await t.seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await t.seed('Account', [
    { id: 'acc-pea', userId: USER, name: 'PEA', type: 'pea', currency: 'EUR' },
  ]);
  await t.seed('Asset', [
    {
      id: 'asset-cw8',
      userId: USER,
      name: 'MSCI World',
      kind: 'etf',
      isin: 'ZZWORLDETF13',
      ticker: 'CW8.PA',
      currency: 'EUR',
      ter: null,
    },
  ]);
  await t.seed('Holding', [
    {
      id: 'hold-pea',
      accountId: 'acc-pea',
      assetId: 'asset-cw8',
      ...typed,
      feesTotal: null,
      worthlessAt: null,
      entryDate: null,
      createdAt: CREATED,
    },
  ]);
  // Three months of month-end quotes, rising: enough for a curve and for a lot placed
  // before the first of them to be visible as a start.
  await t.seed('PriceHistory', [
    { id: 'px-1', assetId: 'asset-cw8', date: day('2026-03-31'), price: '400', currency: 'EUR' },
    { id: 'px-2', assetId: 'asset-cw8', date: day('2026-04-30'), price: '450', currency: 'EUR' },
    { id: 'px-3', assetId: 'asset-cw8', date: day('2026-05-31'), price: '500', currency: 'EUR' },
  ]);
  return t;
}

const me = { id: USER } as never;

/** The controller, with the history rewrite recorded rather than run. */
function controller({ db }: TestDatabase) {
  const snapshots = { runForUser: vi.fn(), rewriteFrom: vi.fn() };
  const api = new PositionsController(
    new PositionsService(db, {} as never),
    {} as never,
    new LotsService(db),
    snapshots as never,
  );
  return { api, snapshots };
}

/** The lots on file in the order they are walked, each decimal as the column gives it. */
async function lots({ db }: TestDatabase) {
  const rows = await db.orm.public.Trade.orderBy(LOT_WALK).all();
  return rows.map((r) => ({
    ...r,
    quantity: r.quantity.toString(),
    unitPrice: r.unitPrice.toString(),
    amount: r.amount.toString(),
    fee: r.fee?.toString() ?? null,
  }));
}

describe('Entering a dated lot on a line', () => {
  it('writes the five stated values, and computes the gross amount', async () => {
    const db = await world();
    await controller(db).api.addLot(me, 'hold-pea', {
      date: '2026-02-14',
      side: 'buy',
      quantity: '2.5',
      unitPrice: '380.40',
      fee: '1.90',
    });
    expect(await lots(db)).toHaveLength(1);
    expect((await lots(db))[0]).toMatchObject({
      userId: USER,
      accountId: 'acc-pea',
      assetId: 'asset-cw8',
      side: 'buy',
      quantity: '2.5',
      unitPrice: '380.4',
      // Quantity times unit price, to the cent, and the fee kept apart: the realized-gain
      // walk reads this column as the gross cost of the order.
      amount: '951',
      fee: '1.9',
      currency: 'EUR',
      // The one value the product writes here beside the demonstration seed's `demo`.
      source: 'manual',
    });
    expect((await lots(db))[0]!.date.toISOString()).toBe('2026-02-14T00:00:00.000Z');
  });

  it("keeps the security's identity on the lot, for the day the line is gone", async () => {
    const db = await world();
    await controller(db).api.addLot(me, 'hold-pea', {
      date: '2026-02-14',
      side: 'buy',
      quantity: '1',
      unitPrice: '400',
    });
    // A line deleted later leaves its lots behind, and these two columns are then all
    // that says what they were lots of.
    expect((await lots(db))[0]).toMatchObject({ isin: 'ZZWORLDETF13', securityName: 'MSCI World' });
  });

  it('accepts a unit price of zero: a free allocation really did cost nothing', async () => {
    const db = await world();
    await controller(db).api.addLot(me, 'hold-pea', {
      date: '2026-02-14',
      side: 'buy',
      quantity: '3',
      unitPrice: '0',
    });
    expect((await lots(db))[0]).toMatchObject({ unitPrice: '0', amount: '0' });
  });

  it('refuses a lot of zero quantity rather than keeping it', async () => {
    const db = await world();
    await expect(
      controller(db).api.addLot(me, 'hold-pea', {
        date: '2026-02-14',
        side: 'buy',
        quantity: '0',
        unitPrice: '400',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await lots(db)).toHaveLength(0);
  });

  it('refuses a sale larger than what the line has bought', async () => {
    const db = await world();
    const { api } = controller(db);
    await api.addLot(me, 'hold-pea', {
      date: '2026-02-14',
      side: 'buy',
      quantity: '4',
      unitPrice: '400',
    });
    await expect(
      api.addLot(me, 'hold-pea', {
        date: '2026-03-01',
        side: 'sell',
        quantity: '5',
        unitPrice: '420',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await lots(db)).toHaveLength(1);
  });

  it('refuses a sale dated before the buy it would sell, which the book then ignores', async () => {
    // A sell of 2013 typed for 2023, in front of a buy of 2019: the sum is fine, but on its
    // day nothing is held, so the walk the books make by date would drop it in silence.
    const db = await world();
    const { api } = controller(db);
    await api.addLot(me, 'hold-pea', {
      date: '2026-05-02',
      side: 'buy',
      quantity: '10',
      unitPrice: '460',
    });
    await expect(
      api.addLot(me, 'hold-pea', {
        date: '2026-03-02',
        side: 'sell',
        quantity: '4',
        unitPrice: '410',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await api.addLot(me, 'hold-pea', {
      date: '2026-06-02',
      side: 'sell',
      quantity: '4',
      unitPrice: '410',
    });
    expect(await lots(db)).toHaveLength(2);
    // Nor may the buy move past the sale it pays for.
    const buy = (await lots(db)).find((l) => l.side === 'buy')!;
    await expect(
      api.patchLot(me, 'hold-pea', buy.id, { date: '2026-07-01' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rewrites the history from the start of the line, not only from the lot', async () => {
    // The first lot on a line replaces every point that line was ever drawn on: it used
    // to be valued at today's quantity from the day it was created, and it is now valued
    // at what the lots say was held. Starting the rewrite at the lot's own date would
    // leave the earlier half drawn under the other rule.
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.addLot(me, 'hold-pea', {
      date: '2026-04-02',
      side: 'buy',
      quantity: '2',
      unitPrice: '440',
    });
    expect(snapshots.rewriteFrom).toHaveBeenCalledWith(USER, CREATED);
    expect(snapshots.runForUser).toHaveBeenCalledTimes(1);
  });

  it("goes back to the lot when it predates the line's creation", async () => {
    // A migrated portfolio: the line was typed this year and bought years ago. The lot is
    // then the earliest day the history has to be recomputed from.
    const db = await world();
    const { api, snapshots } = controller(db);
    await api.addLot(me, 'hold-pea', {
      date: '2015-06-01',
      side: 'buy',
      quantity: '2',
      unitPrice: '180',
    });
    expect(snapshots.rewriteFrom).toHaveBeenCalledWith(USER, day('2015-06-01'));
  });
});

describe('Correcting and deleting a lot', () => {
  async function withLot(db: TestDatabase) {
    const c = controller(db);
    const created = await c.api.addLot(me, 'hold-pea', {
      date: '2026-03-02',
      side: 'buy',
      quantity: '5',
      unitPrice: '400',
      fee: '2.00',
    });
    c.snapshots.rewriteFrom.mockClear();
    c.snapshots.runForUser.mockClear();
    return { ...c, id: created.id };
  }

  it('corrects one field and leaves the others, recomputing the amount', async () => {
    const db = await world();
    const { api, id } = await withLot(db);
    await api.patchLot(me, 'hold-pea', id, { quantity: '6' });
    expect((await lots(db))[0]).toMatchObject({
      quantity: '6',
      unitPrice: '400',
      // Recomputed, because it is a product of the two and one of them moved: leaving it
      // would put a cost of five shares beside a quantity of six.
      amount: '2400',
      fee: '2',
      side: 'buy',
    });
  });

  it('leaves the amount alone when neither the quantity nor the price is corrected', async () => {
    const db = await world();
    const { api, id } = await withLot(db);
    // A lot as a restore can leave it: 5 units at 400, and an amount of 2010 because that
    // is what really left the account. The product of the two columns says 2000, and the
    // cost basis of the line is walked from the amount.
    await db.sql('UPDATE "Trade" SET amount = $1 WHERE id = $2', ['2010.00', id]);

    await api.patchLot(me, 'hold-pea', id, { date: '2026-05-20' });

    // The reader came to fix a day. Re-deriving the amount here would have taken ten euros
    // off their cost basis, silently, on a form that says nothing about money.
    expect((await lots(db))[0]).toMatchObject({ date: day('2026-05-20'), amount: '2010' });
  });

  it('clears the fees with a null, and leaves them when the key is absent', async () => {
    const db = await world();
    const { api, id } = await withLot(db);
    await api.patchLot(me, 'hold-pea', id, { unitPrice: '410' });
    expect((await lots(db))[0]!.fee).toBe('2');
    await api.patchLot(me, 'hold-pea', id, { fee: null });
    expect((await lots(db))[0]!.fee).toBeNull();
  });

  it('rewrites from the older of the two dates when the lot changes day', async () => {
    const db = await world();
    const { api, snapshots, id } = await withLot(db);
    await api.patchLot(me, 'hold-pea', id, { date: '2026-05-20' });
    // The lot left 2 March, so that day is stale too, and the line began before either.
    expect(snapshots.rewriteFrom).toHaveBeenCalledWith(USER, CREATED);
  });

  it('refuses to correct a lot through a line other than its own', async () => {
    const db = await world();
    const { api, id } = await withLot(db);
    await db.seed('Asset', [
      { id: 'asset-other', userId: USER, name: 'S&P 500', kind: 'etf', currency: 'EUR', ter: null },
    ]);
    await db.seed('Holding', [
      {
        id: 'hold-other',
        accountId: 'acc-pea',
        assetId: 'asset-other',
        quantity: '1',
        costBasis: null,
        feesTotal: null,
        worthlessAt: null,
        entryDate: null,
        createdAt: CREATED,
      },
    ]);
    await expect(api.patchLot(me, 'hold-other', id, { quantity: '9' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect((await lots(db))[0]!.quantity).toBe('5');
  });

  it('deletes a lot and rewrites what it carried', async () => {
    const db = await world();
    const { api, snapshots, id } = await withLot(db);
    await api.removeLot(me, 'hold-pea', id);
    expect(await lots(db)).toHaveLength(0);
    expect(snapshots.rewriteFrom).toHaveBeenCalledWith(USER, CREATED);
    expect(snapshots.runForUser).toHaveBeenCalledTimes(1);
  });

  it('refuses to delete a buy that sales have already consumed', async () => {
    const db = await world();
    const { api, id } = await withLot(db);
    await api.addLot(me, 'hold-pea', {
      date: '2026-04-02',
      side: 'sell',
      quantity: '5',
      unitPrice: '450',
    });
    // Taking the buy away would leave the line selling five units it never bought, which
    // is the same impossible quantity a sell typed too large would produce.
    await expect(api.removeLot(me, 'hold-pea', id)).rejects.toBeInstanceOf(BadRequestException);
    expect(await lots(db)).toHaveLength(2);
  });
});

/**
 * The three things a lot table was supposed to unblock, held one by one on the answers
 * the screens read. Each of them was empty or false for every reader who had typed their
 * lines by hand, and each of them is empty or false again the moment a figure stops being
 * computed from the lots.
 */
describe('What the entered lots unlock', () => {
  /** A buy, a second buy and a sell: the shape a realized gain is read off. */
  async function threeLots(db: TestDatabase) {
    const { api } = controller(db);
    await api.addLot(me, 'hold-pea', {
      date: '2026-02-02',
      side: 'buy',
      quantity: '6',
      unitPrice: '380',
    });
    await api.addLot(me, 'hold-pea', {
      date: '2026-03-02',
      side: 'buy',
      quantity: '6',
      unitPrice: '400',
    });
    await api.addLot(me, 'hold-pea', {
      date: '2026-04-02',
      side: 'sell',
      quantity: '2',
      unitPrice: '460',
    });
    return api;
  }

  it('the realized gain stops being unknown and is what the sale brought in', async () => {
    const db = await world();
    const api = controller(db).api;
    // Nothing on file: unknown, and stated as unknown rather than as zero.
    expect((await api.list(me)).summary.realized).toBeNull();

    await threeLots(db);
    const after = await api.list(me);
    // Average cost of twelve units bought for 2280 + 2400 = 4680, so 390 each. Two sold
    // at 460 realized 2 x 70.
    expect(after.summary.realized).toBe('140.00');
    expect(after.summary.total).toBe(sumAmounts([after.summary.unrealized, '140']));
  });

  it('the cost basis and the unit cost come from the lots, and the gain with them', async () => {
    const db = await world(TYPED_TEN);
    const api = controller(db).api;
    // Typed by hand: ten units for 4000, so a unit cost of 400 against a price of 500.
    let row = (await api.list(me)).positions[0]!;
    expect(row.quantityFromLots).toBe(false);
    expect(row.costBasis).toBe('4000.00');
    expect(row.costBasisUnit).toBe('400.00');

    await threeLots(db);
    row = (await api.list(me)).positions[0]!;
    // The ten typed units are the opening lot, so 22 units were bought for 4000 + 4680 =
    // 8680 (394.55 each); the sale of two takes 789.09 of cost out and leaves twenty.
    expect(row.quantityFromLots).toBe(true);
    expect(row.quantity).toBe('20');
    expect(row.costBasis).toBe('7890.91');
    expect(row.costBasisUnit).toBe('394.55');
    expect(row.gainAbs).toBe('2109.09');
    // The amount typed is untouched underneath, ready to come back.
    expect(row.editable.costBasis).toBe('4000');
  });

  it('hands the line back to its stated amount when the last lot goes', async () => {
    const db = await world(TYPED_TEN);
    const api = controller(db).api;
    await threeLots(db);
    const lots = (await api.detail(me, 'hold-pea')).lots;
    // Sells first: taking a buy away while a sell still stands on the line would leave it
    // selling units it never bought, and that is refused. Emptying a line is therefore not
    // an operation in any order, and the message says which lot is in the way.
    const order = [...lots].sort((a, b) => (a.type === b.type ? 0 : a.type === 'sell' ? -1 : 1));
    for (const lot of order) await api.removeLot(me, 'hold-pea', lot.id);
    const row = (await api.list(me)).positions[0]!;
    expect(row.quantityFromLots).toBe(false);
    expect(row.quantity).toBe('10');
    expect(row.costBasis).toBe('4000.00');
    expect(row.costBasisUnit).toBe('400.00');
  });

  it("the line's curve starts at its first buy, not at the first known quote", async () => {
    const db = await world(TYPED_TEN);
    const api = controller(db).api;
    // Without lots the curve is drawn over every stored price, at today's quantity: three
    // month ends, from a March the reader may not have owned anything in.
    const before = await api.detail(me, 'hold-pea');
    expect(before.history.map((p) => p.date)).toEqual(['2026-03-31', '2026-04-30', '2026-05-31']);
    expect(before.history[0]!.value).toBe(4000); // 10 stated units x 400

    await threeLots(db);
    const after = await api.detail(me, 'hold-pea');
    // The typed ten are an opening lot from the day the line was created, then 6 + 6
    // bought and 2 sold: 22 held at the end of March, 20 in April.
    expect(after.history[0]).toEqual({ date: '2026-03-31', value: 8800 }); // 22 x 400
    expect(after.history[1]).toEqual({ date: '2026-04-30', value: 9000 }); // 20 x 450
    expect(after.history[2]).toEqual({ date: '2026-05-31', value: 10000 });
  });

  it('draws nothing before the first lot', async () => {
    // The other half of the same fact: a line whose first lot is in May is not drawn in
    // March at all, rather than drawn at a quantity of zero or at the stated one.
    const db = await world();
    const { api } = controller(db);
    await api.addLot(me, 'hold-pea', {
      date: '2026-05-02',
      side: 'buy',
      quantity: '4',
      unitPrice: '470',
    });
    const detail = await api.detail(me, 'hold-pea');
    expect(detail.history.map((p) => p.date)).toEqual(['2026-05-31']);
  });

  it('the sparkline follows the quantity really held', async () => {
    const db = await world();
    const api = controller(db).api;
    await threeLots(db);
    const row = (await api.list(me)).positions[0]!;
    // Same three prices as the curve, and the same quantities behind them.
    expect(row.spark).toEqual(['4800.00', '4500.00', '5000.00']);
  });

  it('serves the lots with what it takes to correct them one by one', async () => {
    const db = await world();
    const api = controller(db).api;
    await threeLots(db);
    const detail = await api.detail(me, 'hold-pea');
    expect(detail.lots).toHaveLength(3);
    // Oldest first, which is the order the curve reads them in; the screen reverses it.
    expect(detail.lots.map((l) => l.date)).toEqual(['2026-02-02', '2026-03-02', '2026-04-02']);
    expect(detail.lots.map((l) => l.type)).toEqual(['buy', 'buy', 'sell']);
    // The id the correction and the deletion address, and the stored strings the form
    // prefills from: a form filled from the rounded numbers would round the lot on save.
    for (const lot of detail.lots) {
      expect(lot.id).toBeTruthy();
      expect(lot.editable.quantity).toBe(String(lot.quantity));
    }
  });
});

describe('the state machine audit of 2026-11-10, second pass: orders answer one line', () => {
  const accounts = ({ db }: TestDatabase) =>
    new AccountsService(
      db,
      ...(Array(7).fill({}) as [never, never, never, never, never, never, never]),
    );
  const buy = { date: '2026-02-14', side: 'buy', quantity: '10', unitPrice: '400' } as const;
  const held = async (db: TestDatabase) =>
    sumAmounts((await controller(db).api.list(me)).positions.map((p) => p.quantity));

  it('refuses an order while two lines of the security share the account, and keeps 10 + 5', async () => {
    const db = await world(TYPED_TEN);
    await db.seed('Holding', [
      {
        id: 'hold-pea-2',
        accountId: 'acc-pea',
        assetId: 'asset-cw8',
        quantity: '5',
        costBasis: '2500.00',
        createdAt: CREATED,
      },
    ]);
    expect(await held(db)).toBe('15.00');
    await expect(controller(db).api.addLot(me, 'hold-pea', buy)).rejects.toMatchObject({
      status: 409,
    });
    expect(await lots(db)).toEqual([]);
    expect(await held(db)).toBe('15.00');
  });

  it('refuses a second line of a security whose orders answer the first', async () => {
    const db = await world();
    await controller(db).api.addLot(me, 'hold-pea', buy);
    await expect(
      accounts(db).addHolding(USER, 'acc-pea', { isin: 'ZZWORLDETF13', quantity: '5' } as never),
    ).rejects.toMatchObject({ status: 409 });
    expect(await db.db.orm.public.Holding.all()).toHaveLength(1);
  });
});

/**
 * BADL-103 lot 3: the first dated order on a line typed by hand used to replace the typed
 * figures (10 units became 5 after buying 5). The typed position becomes an opening lot.
 */
describe('the first order on a line holding typed figures adds to them', () => {
  it('turns ten typed units into an opening lot, so buying five holds fifteen', async () => {
    const db = await world(TYPED_TEN);
    const { api } = controller(db);
    await api.addLot(me, 'hold-pea', {
      date: '2026-03-02',
      side: 'buy',
      quantity: '5',
      unitPrice: '420',
    });

    const walked = await lots(db);
    expect(walked).toHaveLength(2);
    // The line was created on 10 January: that is where the typed ten begin.
    expect(walked[0]).toMatchObject({
      date: CREATED,
      side: 'buy',
      quantity: '10',
      unitPrice: '400',
      amount: '4000',
      source: 'opening',
    });
    expect(walked[1]).toMatchObject({ quantity: '5', source: 'manual' });
    const row = (await api.list(me)).positions[0]!;
    expect(row.quantity).toBe('15');
    expect(row.costBasis).toBe('6100.00');
  });

  it('a sale of four on typed ten leaves six, and a sale of eleven is refused', async () => {
    const db = await world(TYPED_TEN);
    const { api } = controller(db);
    await expect(
      api.addLot(me, 'hold-pea', {
        date: '2026-03-02',
        side: 'sell',
        quantity: '11',
        unitPrice: '1',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await lots(db)).toHaveLength(0);

    await api.addLot(me, 'hold-pea', {
      date: '2026-03-02',
      side: 'sell',
      quantity: '4',
      unitPrice: '450',
    });
    expect((await api.list(me)).positions[0]!.quantity).toBe('6');
  });

  it('begins the opening lot on the order day when that is earlier than the line', async () => {
    const db = await world(TYPED_TEN);
    await controller(db).api.addLot(me, 'hold-pea', {
      date: '2025-12-01',
      side: 'buy',
      quantity: '1',
      unitPrice: '300',
    });
    const walked = await lots(db);
    expect(walked.map((l) => l.source)).toEqual(['opening', 'manual']);
    expect(walked[0]!.date.toISOString()).toBe('2025-12-01T00:00:00.000Z');
  });

  it('prices the opening lot at the order when no cost was typed, and adds none to a line with lots', async () => {
    const db = await world({ quantity: '10', costBasis: null });
    const { api } = controller(db);
    const order = { date: '2026-03-02', side: 'buy', quantity: '5', unitPrice: '420' } as const;
    await api.addLot(me, 'hold-pea', order);
    expect((await lots(db))[0]).toMatchObject({ unitPrice: '420', amount: '4200' });

    await api.addLot(me, 'hold-pea', { ...order, date: '2026-03-09' });
    expect(await lots(db)).toHaveLength(3);
  });
});
