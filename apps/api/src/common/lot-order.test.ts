import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Decimal } from 'decimal.js';
import { lotBooks, lotKey, LOT_ORDER, LOT_ORDER_DESC, type LotRow } from './lot-quantity';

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
 * This file pins both halves: the walk really is order-dependent, so the constant matters,
 * and every read of the lot table that hands its rows to a walk asks the database for that
 * constant rather than for two thirds of it.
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

  it('asks for a third key, and the same one in both directions', () => {
    expect(LOT_ORDER).toEqual([{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]);
    expect(LOT_ORDER_DESC).toEqual([{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }]);
  });
});

const API_SRC = join(__dirname, '..');

/** One read of the lot table in the product sources. */
interface TradeRead {
  /** Path under apps/api/src. */
  file: string;
  /** What its `orderBy` names: a constant, the keys written out, or nothing at all. */
  orderBy: string;
}

/** The text between an opening `(` already consumed and the `)` that closes it. */
function callArgument(source: string, from: number): string {
  let depth = 0;
  for (let i = from; i < source.length; i++) {
    const c = source[i]!;
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') {
      if (depth === 0) return source.slice(from, i);
      depth--;
    }
  }
  throw new Error(`unbalanced call argument at ${from}`);
}

/** Every `prisma.trade.findMany` of the product sources, in walk order. */
function tradeReads(): TradeRead[] {
  const found: TradeRead[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir).sort()) {
      // The generated client carries `prisma.trade.findMany()` in its own doc comments.
      if (entry === 'generated') continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.endsWith('.ts') || entry.includes('.test.')) continue;
      const source = readFileSync(full, 'utf8');
      for (const match of source.matchAll(/prisma\.trade\.findMany\(/g)) {
        const arg = callArgument(source, match.index + match[0].length);
        const ordered = /orderBy:\s*([^,\n]+)/.exec(arg);
        found.push({
          file: full.slice(API_SRC.length + 1),
          orderBy: ordered ? ordered[1]!.trim() : 'none',
        });
      }
    }
  };
  walk(API_SRC);
  return found;
}

/**
 * Why a read asks for no order at all.
 *
 * Every entry here answers a sum or a set, and a sum does not depend on the order its terms
 * arrive in. A read that grows a walk out of its rows has to leave this list and name the
 * constant, and the assertion below is what makes that a red test rather than a decision
 * somebody takes alone.
 */
const UNORDERED_REASON: Record<string, string> = {
  'data-io/data-io.service.ts':
    'restoreTrades counts the lots an account already carries, by fingerprint, so a file ' +
    'restored twice creates each of them once. A tally of a bag of rows, and the one read ' +
    'here a command-line grep cannot see: the file carries a NUL byte and greps skip it as ' +
    'binary, which is why this list is built with readFileSync.',
  'fees/fees.service.ts':
    'adds up the brokerage stated on the orders of the lines still held. A total of fees ' +
    'is the same total whichever order the rows arrive in, and no average cost is walked ' +
    'here.',
  'positions/lots.service.ts':
    'refuseOversell sums the signed quantities of one line to find out whether a write ' +
    'would take it below zero. A signed sum, and deliberately over the whole line rather ' +
    'than up to the new lot: the check must not depend on the order the reader types in.',
  'recommendations/recommendations.service.ts':
    'reads the dates of the buys to count how many of the last twelve months carry one. A ' +
    'set of months, built by lookup rather than by walking.',
};

describe('every read of the lot table', () => {
  it('asks for the whole order, or for none because it sums', () => {
    const reads = tradeReads();

    expect(reads).toEqual([
      { file: 'accounts/account-performance.service.ts', orderBy: 'LOT_ORDER' },
      { file: 'accounts/accounts.service.ts', orderBy: 'LOT_ORDER' },
      { file: 'accounts/dashboard.service.ts', orderBy: 'LOT_ORDER' },
      { file: 'accounts/snapshots.service.ts', orderBy: 'LOT_ORDER' },
      { file: 'accounts/valuation.service.ts', orderBy: 'LOT_ORDER' },
      { file: 'analytics/analytics.service.ts', orderBy: 'LOT_ORDER' },
      { file: 'data-io/data-io.service.ts', orderBy: 'none' },
      { file: 'fees/fees.service.ts', orderBy: 'none' },
      { file: 'movements/movements.service.ts', orderBy: 'LOT_ORDER_DESC' },
      { file: 'positions/lots.service.ts', orderBy: 'none' },
      { file: 'positions/positions.service.ts', orderBy: 'LOT_ORDER' },
      { file: 'positions/positions.service.ts', orderBy: 'LOT_ORDER_DESC' },
      { file: 'positions/positions.service.ts', orderBy: 'LOT_ORDER' },
      { file: 'recommendations/recommendations.service.ts', orderBy: 'none' },
    ]);

    // No read writes its keys out. Two of the three keys is the defect this file is about,
    // and a hand-written triple is one copy of the decision waiting to fall behind it.
    for (const read of reads) {
      if (read.orderBy === 'none') {
        expect(UNORDERED_REASON[read.file]).toBeTruthy();
        continue;
      }
      expect(['LOT_ORDER', 'LOT_ORDER_DESC']).toContain(read.orderBy);
    }
  });

  it('is the one table this rule is about', () => {
    // The operations list orders the cash table on the same three keys and says why in its
    // own comment. It is not read through `LOT_ORDER` because a Transaction is not a lot,
    // and pointing one constant at both tables would tie two schemas together for a
    // coincidence of column names.
    const source = readFileSync(join(API_SRC, 'movements/movements.service.ts'), 'utf8');
    expect(source).toContain("orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }]");
  });
});

describe('the walk the constant protects', () => {
  it('is the one that turns lots into money, not the one that counts them', () => {
    // Guard on the shape of the book itself: a fourth figure derived from the lots would
    // inherit the same order dependence and has to be thought about here.
    const b = book([lot('buy', '1', '100', new Date('2020-01-01T00:00:00.000Z'))]);
    expect(Object.keys(b).sort()).toEqual(['cost', 'fees', 'quantity', 'realized']);
    expect(b.cost).toBeInstanceOf(Decimal);
  });
});
