import { describe, expect, it, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { FakePrisma } from '../common/fake-prisma';
import { fakePriceReads } from '../common/fake-prices';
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
  price: new Decimal(price),
  date: new Date(`${date}T00:00:00.000Z`),
});

function account(over: Record<string, unknown>) {
  return {
    id: 'acc',
    name: 'PEA',
    type: 'pea',
    institution: null,
    costBasis: null,
    archivedAt: null,
    openedAt: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    createdAt: new Date('2021-01-01'),
    holdings: [],
    manualBalances: [],
    ...over,
  };
}

const holding = (
  assetId: string,
  quantity: string,
  costBasis: string | null,
  over: Record<string, unknown> = {},
) => ({
  assetId,
  quantity: new Decimal(quantity),
  costBasis: costBasis === null ? null : new Decimal(costBasis),
  worthlessAt: null,
  asset: { kind: 'etf', currency: 'EUR' },
  ...over,
});

function valuationService(accounts: unknown[], prices: unknown[]) {
  const prisma = {
    account: { findMany: vi.fn().mockResolvedValue(accounts) },
    $queryRaw: fakePriceReads(prices),
    // No dated lot anywhere in this file: every line below is held in the quantity that
    // was stated, which is the state the cases here are about.
    trade: { findMany: vi.fn().mockResolvedValue([]) },
  };
  return new ValuationService(prisma as never);
}

const DECLARED = new Date('2026-07-28T09:12:00.000Z');

describe('ValuationService: a line declared worthless is worth zero, and says so', () => {
  it('is worth zero despite a stored quote, because the declaration beats the source', async () => {
    const svc = valuationService(
      [
        account({
          holdings: [
            holding('a-live', '10', '1000'),
            holding('a-dead', '20', '3000', { worthlessAt: DECLARED }),
          ],
        }),
      ],
      // The dead line still has a stored price: the last one before it fell. That is
      // exactly the figure the declaration exists to replace, so if it leaked into the
      // total this line would be worth 20 x 40 = 800 EUR.
      [priceRow('a-live', '150', '2026-07-20'), priceRow('a-dead', '40', '2026-07-02')],
    );
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.valueEur).toBe('1500.00');
  });

  it('is not counted among the unpriced lines: the total is complete', async () => {
    const svc = valuationService(
      [
        account({
          holdings: [
            holding('a-live', '10', '1000'),
            holding('a-dead', '20', '3000', { worthlessAt: DECLARED }),
            holding('a-mute', '5', null),
          ],
        }),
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
    const svc = valuationService(
      [
        account({
          holdings: [
            holding('a-live', '10', '1000'),
            holding('a-dead', '20', '3000', { worthlessAt: DECLARED }),
          ],
        }),
      ],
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
    const svc = valuationService(
      [
        account({
          holdings: [
            holding('a-dead', '20', '3000', {
              worthlessAt: DECLARED,
              asset: { kind: 'stock', currency: 'USD' },
            }),
          ],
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
  function positions(holdings: unknown[], prices: unknown[]) {
    const prisma = {
      holding: { findMany: vi.fn().mockResolvedValue(holdings) },
      $queryRaw: fakePriceReads(prices),
      trade: {
        findMany: vi.fn().mockResolvedValue([]),
        groupBy: vi.fn().mockResolvedValue([]),
      },
    };
    return new PositionsService(prisma as never, {} as never);
  }

  const line = (id: string, assetId: string, over: Record<string, unknown> = {}) => ({
    id,
    assetId,
    quantity: new Decimal('20'),
    costBasis: new Decimal('3000'),
    feesTotal: null,
    accountId: 'acc',
    worthlessAt: null,
    asset: { name: id, ticker: id, isin: null, kind: 'etf', ter: null, currency: 'EUR' },
    account: { name: 'PEA', type: 'pea', openedAt: null },
    ...over,
  });

  it('serves a value of zero with an absent quote, which nothing else does', async () => {
    const svc = positions(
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
    const svc = positions([line('h-dead', 'a-dead', { worthlessAt: DECLARED })], []);
    const res = await svc.computeForUser('u1');

    expect(res.positions[0]!.gainAbs).toBe('-3000.00');
    expect(res.positions[0]!.gainPct).toBe(-100);
    expect(res.summary.unrealized).toBe('-3000.00');
  });

  it("separates the two zeros in the total's counters", async () => {
    const svc = positions(
      [line('h-dead', 'a-dead', { worthlessAt: DECLARED }), line('h-mute', 'a-mute')],
      [],
    );
    const res = await svc.computeForUser('u1');
    expect(res.pricing.unpricedHoldings).toBe(1);
    expect(res.pricing.worthlessHoldings).toBe(1);
    expect(res.pricing.pricedHoldings).toBe(0);
  });

  it("drops the line's curve to zero instead of leaving it on its last quote", async () => {
    const svc = positions(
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
    const dead = line('h-dead', 'a-dead', { worthlessAt: DECLARED });
    const prisma = {
      holding: { findFirst: vi.fn().mockResolvedValue(dead) },
      priceHistory: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            priceRow('a-dead', '50', '2026-06-02'),
            priceRow('a-dead', '40', '2026-07-02'),
          ]),
      },
      trade: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'lot',
            date: new Date('2026-01-05T00:00:00.000Z'),
            side: 'buy',
            quantity: new Decimal('20'),
            unitPrice: new Decimal('150'),
            amount: new Decimal('3000'),
            fee: null,
          },
        ]),
      },
    };
    const detail = await new PositionsService(prisma as never, {} as never).getPosition(
      'u1',
      'h-dead',
    );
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

  function world(
    prices: Date[] = [LAST_QUOTE, new Date('2026-03-09T00:00:00.000Z')],
    declaredAt: Date | null = null,
  ) {
    const db = new FakePrisma();
    db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
    db.seed('account', [{ id: 'acc-cto', userId: USER, name: 'CTO', type: 'cto' }]);
    db.seed('asset', [{ id: 'asset-x', userId: USER, name: 'Wirecard', kind: 'stock' }]);
    db.seed(
      'priceHistory',
      prices.map((date, i) => ({
        id: `price-${i}`,
        assetId: 'asset-x',
        date,
        price: '40',
        currency: 'EUR',
      })),
    );
    db.seed('holding', [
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

  const service = (db: FakePrisma) =>
    new AccountsService(
      db.client(),
      unreachable,
      unreachable,
      unreachable,
      unreachable,
      unreachable,
      unreachable,
      unreachable,
    );
  const row = (db: FakePrisma) => db.rows('holding').find((h) => h.id === 'hold-x')!;

  it('dates the declaration from the last known quote, not from the day it was entered', async () => {
    const db = world();
    const svc = service(db);
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: true });
    // Declared in August, dated March: the day the reader said so is not the day the
    // share died, and the second one is the one the history needs.
    expect(row(db).worthlessAt).toEqual(LAST_QUOTE);
  });

  it('does not move the date again on the next save', async () => {
    const db = world();
    const svc = service(db);
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: true });
    const first = row(db).worthlessAt as Date;

    // Re-saving the same form must not move the date, and must not go looking for a
    // fresher quote either: the declaration was already dated once.
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { quantity: '20', worthless: true });
    expect(row(db).worthlessAt).toBe(first);
  });

  it('takes the newest known quote, not the first one to hand', async () => {
    const db = world([
      new Date('2026-01-20T00:00:00.000Z'),
      LAST_QUOTE,
      new Date('2026-02-11T00:00:00.000Z'),
    ]);
    const svc = service(db);
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: true });
    expect(row(db).worthlessAt).toEqual(LAST_QUOTE);
  });

  it('falls back on today when the line never had a single quote', async () => {
    // A line entered by hand that no source ever answered for has no last quote, and
    // there is nothing to deduce from. Today is not a guess: the reader really did
    // say so today. Inventing a plausible past date would be the one thing worse
    // than the date being late.
    const db = world([]);
    const svc = service(db);
    const before = utcToday();
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: true });
    expect(row(db).worthlessAt).toEqual(before);
  });

  it('leaves a declaration already recorded alone', async () => {
    // A declaration written before this rule carries the day it was written, and
    // nothing here goes back over it: rewriting stored days behind the reader would
    // move curves they never asked to move, and the day they wrote is at least a
    // day something really happened on.
    const WRITTEN = new Date('2026-08-01T09:12:00.000Z');
    const db = world(undefined, WRITTEN);
    const svc = service(db);
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { quantity: '25', worthless: true });
    expect(row(db).worthlessAt).toEqual(WRITTEN);
  });

  it('resets the date when the reader states it again', async () => {
    // Which is the way out for one of those: taking the declaration back and making
    // it again recomputes the day from the prices. The form says exactly that next
    // to the box.
    const db = world(undefined, new Date('2026-08-01T09:12:00.000Z'));
    const svc = service(db);
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: false });
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: true });
    expect(row(db).worthlessAt).toEqual(LAST_QUOTE);
  });

  it('takes the declaration back when the reader unticks it', async () => {
    const db = world();
    const svc = service(db);
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: true });
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: false });
    expect(row(db).worthlessAt).toBeNull();
  });

  it('an absent key leaves the state alone', async () => {
    const db = world();
    const svc = service(db);
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { worthless: true });
    // A form that only corrects a quantity must not undeclare a dead line by omission.
    await svc.updateHolding(USER, 'acc-cto', 'hold-x', { quantity: '25' });
    expect(row(db).worthlessAt).toBeInstanceOf(Date);
    expect(row(db).quantity).toBe('25');
  });

  it('refuses anything but a boolean', async () => {
    const bad = plainToInstance(PatchHoldingDto, { worthless: 'oui' });
    expect((await validate(bad)).length).toBe(1);
    const ok = plainToInstance(PatchHoldingDto, { worthless: true });
    expect(await validate(ok)).toEqual([]);
  });
});
