import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { AccountsService } from './accounts.service';
import { PatchHoldingDto } from './dto';
import { ValuationService } from './valuation.service';
import { PositionsService } from '../positions/positions.service';
import { utcToday } from '../common/date-utc';

/**
 * The asset that is genuinely worth nothing.
 *
 * The rule of point 7, "a quote is a quote only when it is finite and strictly
 * positive", is kept exactly as it is: all three sources answer zero when they have
 * nothing, so a zero arriving from one of them is a failure and never a fact. The
 * consequence was that a delisted share, a wound-up fund or a dead token stayed
 * forever at the last price they had on the way down, and no reader could say
 * otherwise.
 *
 * What is proved here is the state that answers it: a day, written by a person and by
 * nothing else, that makes the line worth zero and says so. Three things follow, and
 * each has its test below:
 *
 *  - the declaration beats the stored quote, which is the whole point;
 *  - the loss is kept, which is why the line is not simply deleted;
 *  - the total stops calling itself incomplete, because it is not.
 */

const priceRow = (assetId: string, price: string, date: string) => ({
  assetId,
  price,
  date: new Date(`${date}T00:00:00.000Z`),
});

/** A line of the PEA, and the security it holds: an ETF in euros unless a case says otherwise. */
interface Line {
  id?: string;
  assetId: string;
  quantity: string;
  costBasis: string | null;
  worthlessAt?: Date | null;
  kind?: string;
  currency?: string;
}

const holding = (
  assetId: string,
  quantity: string,
  costBasis: string | null,
  over: Partial<Line> = {},
): Line => ({ assetId, quantity, costBasis, ...over });

/** Alice's PEA holding these lines, quoted these days, with these dated lots. */
async function seeded(
  lines: Line[],
  prices: ReturnType<typeof priceRow>[],
  lots: Record<string, unknown>[] = [],
) {
  const t = await emptyDatabase();
  await t.seed('User', [{ id: 'u1', email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await t.seed('Account', [
    { id: 'acc', userId: 'u1', name: 'PEA', type: 'pea', createdAt: new Date('2021-01-01') },
  ]);
  await t.seed(
    'Asset',
    lines.map((l) => ({
      id: l.assetId,
      userId: 'u1',
      name: l.id ?? l.assetId,
      ticker: l.id ?? null,
      kind: l.kind ?? 'etf',
      currency: l.currency ?? 'EUR',
    })),
  );
  await t.seed(
    'Holding',
    lines.map((l) => ({
      id: l.id,
      accountId: 'acc',
      assetId: l.assetId,
      quantity: l.quantity,
      costBasis: l.costBasis,
      worthlessAt: l.worthlessAt ?? null,
    })),
  );
  await t.seed('PriceHistory', prices);
  await t.seed(
    'Trade',
    lots.map((l) => ({ userId: 'u1', accountId: 'acc', ...l })),
  );
  return t;
}

async function valuationService(lines: Line[], prices: ReturnType<typeof priceRow>[]) {
  // No dated lot anywhere in this file: every line below is held in the quantity that
  // was stated, which is the state the cases here are about.
  return new ValuationService((await seeded(lines, prices)).db);
}

const DECLARED = new Date('2026-07-28T09:12:00.000Z');

describe('ValuationService: a line declared worthless is worth zero, and says so', () => {
  it('is worth zero despite a stored quote, because the declaration beats the source', async () => {
    const svc = await valuationService(
      [holding('a-live', '10', '1000'), holding('a-dead', '20', '3000', { worthlessAt: DECLARED })],
      // The dead line still has a stored price: the last one before it fell. That is
      // exactly the figure the declaration exists to replace, so if it leaked into the
      // total this line would be worth 20 x 40 = 800 EUR.
      [priceRow('a-live', '150', '2026-07-20'), priceRow('a-dead', '40', '2026-07-02')],
    );
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.valueEur).toBe('1500.00');
  });

  it('is not counted among the unpriced lines: the total is complete', async () => {
    const svc = await valuationService(
      [
        holding('a-live', '10', '1000'),
        holding('a-dead', '20', '3000', { worthlessAt: DECLARED }),
        holding('a-mute', '5', null),
      ],
      [priceRow('a-live', '150', '2026-07-20')],
    );
    const res = await svc.computeForUser('u1');
    const acc = res.accounts[0]!;

    // Three lines, three states, three different counters. The dead one weighs zero
    // like the mute one and means the opposite: one is a hole in the figure, the other
    // is the figure being right.
    expect(acc.pricedHoldings).toBe(1);
    expect(acc.unpricedHoldings).toBe(1);
    expect(acc.worthlessHoldings).toBe(1);
    expect(res.pricing).toEqual({
      pricedHoldings: 1,
      unpricedHoldings: 1,
      worthlessHoldings: 1,
      asOf: '2026-07-20',
      asOfByKind: { etf: '2026-07-20' },
      foreignCurrency: [],
    });
  });

  it('keeps the loss: the amount invested still counts against a value of zero', async () => {
    const svc = await valuationService(
      [holding('a-live', '10', '1000'), holding('a-dead', '20', '3000', { worthlessAt: DECLARED })],
      [priceRow('a-live', '150', '2026-07-20')],
    );
    const acc = (await svc.computeForUser('u1')).accounts[0]!;

    // 1500 of value against 4000 invested. The 3000 lost on the dead line is the whole
    // reason the row is kept rather than deleted, and deleting it would have shown a
    // tidy +500 on an account that is down 2500.
    expect(acc.gainAbs).toBe('-2500.00');
    expect(acc.costBasis).toBeNull();
  });

  it("does not charge a dead line's currency to the missing conversions", async () => {
    const svc = await valuationService(
      [
        holding('a-dead', '20', '3000', {
          worthlessAt: DECLARED,
          kind: 'stock',
          currency: 'USD',
        }),
      ],
      [],
    );
    // A delisted American share is not worth nothing because nothing converts dollars.
    // Naming the currency here would send the reader after a conversion that would
    // change the figure by exactly zero.
    expect((await svc.computeForUser('u1')).pricing.foreignCurrency).toEqual([]);
  });
});

describe('PositionsService: the dead line shows zero, not a dash', () => {
  async function positions(lines: Line[], prices: ReturnType<typeof priceRow>[]) {
    return new PositionsService((await seeded(lines, prices)).db, {} as never);
  }

  const line = (id: string, assetId: string, over: Partial<Line> = {}): Line => ({
    id,
    assetId,
    quantity: '20',
    costBasis: '3000',
    ...over,
  });

  it('serves a value of zero with an absent quote, which nothing else does', async () => {
    const svc = await positions(
      [line('h-dead', 'a-dead', { worthlessAt: DECLARED }), line('h-mute', 'a-mute')],
      [priceRow('a-dead', '40', '2026-07-02')],
    );
    const res = await svc.computeForUser('u1');

    const dead = res.positions.find((p) => p.id === 'h-dead')!;
    // No price: there is no quote of zero, and inventing one would read as a market
    // that prices the share at nothing rather than as a reader who says it is over.
    expect(dead.price).toBeNull();
    expect(dead.priceDate).toBeNull();
    // A real zero all the same: the amount is known. That pair, a null price and a
    // non-null value, exists on this line and on no other.
    expect(dead.value).toBe('0.00');
    expect(dead.worthlessAt).toBe('2026-07-28');

    const mute = res.positions.find((p) => p.id === 'h-mute')!;
    expect(mute.value).toBeNull();
    expect(mute.worthlessAt).toBeNull();
  });

  it('counts the whole loss in the latent gain', async () => {
    const svc = await positions([line('h-dead', 'a-dead', { worthlessAt: DECLARED })], []);
    const res = await svc.computeForUser('u1');

    expect(res.positions[0]!.gainAbs).toBe('-3000.00');
    expect(res.positions[0]!.gainPct).toBe(-100);
    expect(res.summary.unrealized).toBe('-3000.00');
  });

  it("separates the two zeros in the total's counters", async () => {
    const svc = await positions(
      [line('h-dead', 'a-dead', { worthlessAt: DECLARED }), line('h-mute', 'a-mute')],
      [],
    );
    const res = await svc.computeForUser('u1');
    expect(res.pricing.unpricedHoldings).toBe(1);
    expect(res.pricing.worthlessHoldings).toBe(1);
    expect(res.pricing.pricedHoldings).toBe(0);
  });

  it("drops the line's curve to zero instead of leaving it on its last quote", async () => {
    const svc = await positions(
      [line('h-dead', 'a-dead', { worthlessAt: DECLARED })],
      [priceRow('a-dead', '40', '2026-07-02'), priceRow('a-dead', '50', '2026-06-02')],
    );
    const spark = (await svc.computeForUser('u1')).positions[0]!.spark;
    // The stored prices stop on the last day the share still quoted, so without the
    // fall the curve would end at 800 EUR next to a row that says the line is worth
    // nothing.
    expect(spark[spark.length - 1]).toBe('0.00');
    expect(spark).toContain('1000.00');
  });

  it('ends the detail curve at zero and reads every lot as a total loss', async () => {
    const t = await seeded(
      [line('h-dead', 'a-dead', { worthlessAt: DECLARED })],
      [priceRow('a-dead', '50', '2026-06-02'), priceRow('a-dead', '40', '2026-07-02')],
      [
        {
          id: 'lot',
          assetId: 'a-dead',
          date: new Date('2026-01-05T00:00:00.000Z'),
          side: 'buy',
          quantity: '20',
          unitPrice: '150',
          amount: '3000',
        },
      ],
    );
    const detail = await new PositionsService(t.db, {} as never).getPosition('u1', 'h-dead');
    // Month ends: July's last word is the declaration, not the quote of the 2nd.
    expect(detail.history.map((p) => p.value)).toEqual([1000, 0]);
    expect(detail.history.at(-1)!.date).toBe('2026-07-28');
    expect(detail.lots[0]!.perfSince).toBe(-100);
  });
});

describe('The route that declares, and the one that takes it back', () => {
  const USER = 'user-1';
  const unreachable = null as never;

  /**
   * A share that stopped quoting in March, in a world where today is August. The
   * gap between the two is the whole subject: the reader is about to declare in
   * August something that happened in March.
   */
  const LAST_QUOTE = new Date('2026-03-10T00:00:00.000Z');

  async function world(
    prices: Date[] = [LAST_QUOTE, new Date('2026-03-09T00:00:00.000Z')],
    declaredAt: Date | null = null,
  ) {
    const db = await emptyDatabase();
    await db.seed('User', [
      { id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' },
    ]);
    await db.seed('Account', [{ id: 'acc-cto', userId: USER, name: 'CTO', type: 'cto' }]);
    await db.seed('Asset', [{ id: 'asset-x', userId: USER, name: 'Wirecard', kind: 'stock' }]);
    await db.seed(
      'PriceHistory',
      prices.map((date, i) => ({
        id: `price-${i}`,
        assetId: 'asset-x',
        date,
        price: '40',
        currency: 'EUR',
      })),
    );
    await db.seed('Holding', [
      {
        id: 'hold-x',
        accountId: 'acc-cto',
        assetId: 'asset-x',
        quantity: '20',
        costBasis: '3000.00',
        feesTotal: null,
        worthlessAt: declaredAt,
        entryDate: null,
        createdAt: new Date('2026-01-05T00:00:00.000Z'),
      },
    ]);
    return db;
  }

  const service = (db: TestDatabase) =>
    new AccountsService(
      db.db,
      unreachable,
      unreachable,
      unreachable,
      unreachable,
      unreachable,
      unreachable,
      unreachable,
    );
  const row = async (db: TestDatabase) =>
    (await db.db.orm.public.Holding.where({ id: 'hold-x' }).first())!;

  it('dates the declaration from the last known quote, not from the day it was entered', async () => {
    const db = await world();
    const svc = service(db);
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: true });
    // Declared in August, dated March: the day the reader said so is not the day the
    // share died, and the second one is the one the history needs.
    expect((await row(db)).worthlessAt).toEqual(LAST_QUOTE);
  });

  it('does not move the date again on the next save', async () => {
    const db = await world();
    const svc = service(db);
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: true });
    const first = (await row(db)).worthlessAt;
    await db.seed('PriceHistory', [
      { assetId: 'asset-x', date: new Date('2026-04-01T00:00:00.000Z'), price: '40' },
    ]);

    // Re-saving the same form must not move the date, and must not go looking for a
    // fresher quote either: the declaration was already dated once.
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { quantity: '20', worthless: true });
    expect((await row(db)).worthlessAt).toEqual(first);
  });

  it('takes the newest known quote, not the first one to hand', async () => {
    const db = await world([
      new Date('2026-01-20T00:00:00.000Z'),
      LAST_QUOTE,
      new Date('2026-02-11T00:00:00.000Z'),
    ]);
    const svc = service(db);
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: true });
    expect((await row(db)).worthlessAt).toEqual(LAST_QUOTE);
  });

  it('falls back on today when the line never had a single quote', async () => {
    // A line entered by hand that no source ever answered for has no last quote, and
    // there is nothing to deduce from. Today is not a guess: the reader really did
    // say so today. Inventing a plausible past date would be the one thing worse
    // than the date being late.
    const db = await world([]);
    const svc = service(db);
    const before = utcToday();
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: true });
    expect((await row(db)).worthlessAt).toEqual(before);
  });

  it('leaves a declaration already recorded alone', async () => {
    // A declaration written before this rule carries the day it was written, and
    // nothing here goes back over it: rewriting stored days behind the reader would
    // move curves they never asked to move, and the day they wrote is at least a
    // day something really happened on.
    const WRITTEN = new Date('2026-08-01T09:12:00.000Z');
    const db = await world(undefined, WRITTEN);
    const svc = service(db);
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { quantity: '25', worthless: true });
    expect((await row(db)).worthlessAt).toEqual(WRITTEN);
  });

  it('resets the date when the reader states it again', async () => {
    // Which is the way out for one of those: taking the declaration back and making
    // it again recomputes the day from the prices. The form says exactly that next
    // to the box.
    const db = await world(undefined, new Date('2026-08-01T09:12:00.000Z'));
    const svc = service(db);
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: false });
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: true });
    expect((await row(db)).worthlessAt).toEqual(LAST_QUOTE);
  });

  it('takes the declaration back when the reader unticks it', async () => {
    const db = await world();
    const svc = service(db);
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: true });
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: false });
    expect((await row(db)).worthlessAt).toBeNull();
  });

  it('an absent key leaves the state alone', async () => {
    const db = await world();
    const svc = service(db);
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: true });
    // A form that only corrects a quantity must not undeclare a dead line by omission.
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { quantity: '25' });
    expect((await row(db)).worthlessAt).toBeInstanceOf(Date);
    expect((await row(db)).quantity.toString()).toBe('25');
  });

  it('refuses anything but a boolean', async () => {
    const bad = plainToInstance(PatchHoldingDto, { worthless: 'oui' });
    expect((await validate(bad)).length).toBe(1);
    const ok = plainToInstance(PatchHoldingDto, { worthless: true });
    expect(await validate(ok)).toEqual([]);
  });
});
