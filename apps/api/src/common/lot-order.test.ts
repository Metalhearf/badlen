import { describe, it, expect } from 'vitest';
import { Decimal } from 'decimal.js';
import {
  lotBooks,
  lotKey,
  lotSide,
  lotSign,
  readLots,
  signedAmount,
  signedQuantity,
  type LotReadOrder,
  type LotRow,
} from './lot-quantity';

/**
 * The order the lots of one line are walked in, and why two of the three keys are not
 * enough.
 *
 * An average cost depends on what came before it. Sell two coins in the morning and buy one
 * back in the afternoon, and the sale is measured against the cost of what was held before
 * the purchase; put the same three orders through in the other order and the purchase joins
 * the average the sale is then measured against. Same day, same three lots, two different
 * cost bases and two different realized gains.
 *
 * `date` alone leaves every same-day lot free, and `date, createdAt` still leaves free every
 * lot written in one statement: a restore, an import and a seed stamp a whole portfolio with
 * one `createdAt`. That is not a hypothesis about what a file could contain. A real reader's
 * portfolio carries three orders on one coin dated the same day and stamped the same
 * millisecond, and the two orders the database is free to return them in put the line's cost
 * basis, its unrealized gain and the page's realized total each 0.84 apart, with nothing in
 * the product choosing which. The figure moved on nothing more than a scan.
 *
 * `id` closes it, not because a cuid says when an order was passed, but because an arbitrary
 * tie has to be broken the same way every time: one screen twice, and two screens once, have
 * to describe one history. The operations list had already learned this a file away, where
 * its comment says a `createMany` ties on `createdAt` so the newest N would not be a stable
 * N; the walks that turn lots into money had not.
 *
 * This file pins both halves: the walk really is order-dependent, so the order matters,
 * and `readLots`, the one read of the lot table, asks the database for the whole of it
 * whenever a caller says the rows are going to be walked. No read can ask for two thirds
 * of it, or forget to ask, because no read writes an `orderBy` of its own any more.
 */

const ACCOUNT = 'compte-1';
const ASSET = 'titre-1';
const DAY = new Date('2017-12-22T00:00:00.000Z');

/** One lot of the single line these cases are about. */
function lot(side: 'buy' | 'sell', quantity: string, amount: string, date = DAY): LotRow {
  return { accountId: ACCOUNT, assetId: ASSET, date, side, quantity, amount };
}

/** The book of that line, walked over the lots in the order they are given. */
function book(lots: LotRow[]) {
  return lotBooks(lots).get(lotKey(ACCOUNT, ASSET))!;
}

describe('the order a line s lots are walked in', () => {
  it('books two different gains for the same three orders of one day', () => {
    // Held before the day: 10 units that cost 1000, so 100 a unit.
    const opening = lot('buy', '10', '1000', new Date('2017-01-02T00:00:00.000Z'));
    // The day itself: two sales of 2 units at 130 each, and a purchase of 2 at 140.
    const sellOne = lot('sell', '2', '260');
    const sellTwo = lot('sell', '2', '260');
    const buyBack = lot('buy', '2', '280');

    // Sales first. Both are measured against the opening average of 100, so each books
    // 260 - 200 = 60, and the purchase lands after them: 12 - 4 + 2 = 8 units left, and
    // 1000 - 200 - 200 + 280 = 880 of cost.
    const sold = book([opening, sellOne, sellTwo, buyBack]);
    expect(sold.realized.toFixed(2)).toBe('120.00');
    expect(sold.cost.toFixed(2)).toBe('880.00');
    expect(sold.quantity.toFixed(0)).toBe('8');

    // Purchase first. The average the sales are then measured against is
    // (1000 + 280) / 12 = 106.666..., so each books 260 - 213.33 = 46.67 and the two
    // together 93.33. The line ends on the same 8 units, having taken 426.67 of cost out
    // instead of 400: 1280 - 426.67 = 853.33.
    const bought = book([opening, buyBack, sellOne, sellTwo]);
    expect(bought.realized.toFixed(2)).toBe('93.33');
    expect(bought.cost.toFixed(2)).toBe('853.33');
    expect(bought.quantity.toFixed(0)).toBe('8');

    // The whole point: 26.67 of one reader's money, moved from one figure to the other by
    // nothing. The gain already taken and the cost still held move together and in
    // opposite directions, which is what one walk answering both guarantees.
    expect(sold.realized.minus(bought.realized).toFixed(2)).toBe('26.67');
    expect(sold.cost.minus(bought.cost).toFixed(2)).toBe('26.67');
  });

  it('leaves the quantity alone, which is why nothing ever caught it', () => {
    const lots = [
      lot('buy', '10', '1000', new Date('2017-01-02T00:00:00.000Z')),
      lot('sell', '2', '260'),
      lot('buy', '2', '280'),
    ];
    const forward = book(lots);
    const backward = book([lots[0]!, lots[2]!, lots[1]!]);
    // A quantity is a signed sum, and a sum does not care in which order it is added up.
    // The net worth, the value of an account and every curve read the quantity, so they
    // all stayed right while the two figures above moved.
    expect(forward.quantity.toFixed(0)).toBe(backward.quantity.toFixed(0));
    expect(forward.cost.equals(backward.cost)).toBe(false);
  });
});

/** The arguments the last `findMany` was called with, and nothing else. */
function spy() {
  const calls: Array<Record<string, unknown>> = [];
  const db = {
    trade: {
      findMany: (args: Record<string, unknown>) => {
        calls.push(args);
        return Promise.resolve([]);
      },
    },
  };
  return { db: db as Parameters<typeof readLots>[0], calls };
}

/** What one read asks the database to order by, for a caller that said `order`. */
async function orderByOf(order: LotReadOrder): Promise<unknown> {
  const { db, calls } = spy();
  await readLots(db, { where: { userId: 'u' }, order, select: { date: true } });
  return calls[0]!['orderBy'];
}

describe('the one read of the lot table', () => {
  it('asks for a third key, and the same one in both directions', async () => {
    expect(await orderByOf('walk')).toEqual([{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]);
    expect(await orderByOf('newest')).toEqual([
      { date: 'desc' },
      { createdAt: 'desc' },
      { id: 'desc' },
    ]);
  });

  it('asks for no order at all when the caller only sums', async () => {
    // Not an empty `orderBy`, which PostgreSQL would still be free to read as a sort:
    // the key is absent, so the read costs no sort nobody looks at.
    expect(await orderByOf('unordered')).toBeUndefined();
  });

  it('leaves the caller its own where, select and take', async () => {
    const { db, calls } = spy();
    await readLots(db, {
      where: { accountId: 'a' },
      order: 'newest',
      take: 5,
      select: { id: true },
    });
    expect(calls[0]).toEqual({
      where: { accountId: 'a' },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: 5,
      select: { id: true },
    });
  });

  it('asks for every column when the caller names none', async () => {
    // The restore fingerprints a whole row, so `select` is absent rather than a
    // hand-written list of columns that a new one would fall behind.
    const { db, calls } = spy();
    await readLots(db, { where: { accountId: 'a' }, order: 'unordered' });
    expect(calls[0]).toEqual({ where: { accountId: 'a' } });
  });
});

describe('which way a lot moves', () => {
  it('is a sale only on the word itself', () => {
    expect(lotSign('sell')).toBe(-1);
    expect(lotSign('buy')).toBe(1);
    // A restored row whose side is empty or misspelt adds units rather than silently
    // taking them away: a quantity nobody meant to reduce is the safer wrong answer.
    expect(lotSign('')).toBe(1);
    expect(lotSign('SELL')).toBe(1);
    expect(lotSide('sell')).toBe('sell');
    expect(lotSide('')).toBe('buy');
  });

  it('signs the quantity and the money the same way', () => {
    expect(signedQuantity({ side: 'sell', quantity: '3' }).toFixed(0)).toBe('-3');
    expect(signedQuantity({ side: 'buy', quantity: '3' }).toFixed(0)).toBe('3');
    expect(signedAmount({ side: 'sell', amount: '260' }).toFixed(2)).toBe('-260.00');
    // The stored amount is unsigned, and a restored file carrying a negative one must not
    // turn a sale into money in.
    expect(signedAmount({ side: 'sell', amount: '-260' }).toFixed(2)).toBe('-260.00');
    expect(signedAmount({ side: 'buy', amount: '-260' }).toFixed(2)).toBe('260.00');
  });
});

describe('the walk the constant protects', () => {
  it('is the one that turns lots into money, not the one that counts them', () => {
    // Guard on the shape of the book itself: another figure derived from the lots would
    // inherit the same order dependence and has to be thought about here. `feesIncomplete`
    // is the one field that does not: it says whether a lot stated no fee, which no order
    // of the same lots changes.
    const b = book([lot('buy', '1', '100', new Date('2020-01-01T00:00:00.000Z'))]);
    expect(Object.keys(b).sort()).toEqual([
      'cost',
      'fees',
      'feesIncomplete',
      'quantity',
      'realized',
    ]);
    expect(b.cost).toBeInstanceOf(Decimal);
  });
});
