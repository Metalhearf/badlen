import { Decimal } from 'decimal.js';

/**
 * What a held line is really made of, when two accounts of it exist side by side.
 *
 * A reader states a quantity and an amount invested when they add a line. They record
 * dated lots when they want that line's history back. Both are hand-typed, neither is
 * derived from the other, and the moment both exist the same security carries two
 * quantities and two costs. The rule is that the lots decide, and it is not about the
 * quantity alone: everything a purchase history can produce comes from the lots as soon
 * as there is one, and what was typed by hand stops being read.
 *
 * - a line carrying no lot keeps the quantity and the amount that were stated, so nothing
 *   changes for anybody who never wanted to type a lot;
 * - a line carrying at least one is held in the signed sum of its lots and cost what the
 *   average-cost walk of those lots says its remaining units cost;
 * - nothing here writes to either stated column, so deleting the last lot hands the line
 *   back to both, exactly as they were typed.
 *
 * That single book is also where the realized gain comes from, and it has to be: a cost
 * basis walked one way and a realized gain walked another would put two answers on one
 * screen again, one step further down.
 *
 * A quantity is never answered negative. A file restored with more sells than buys on one
 * line would otherwise give it a negative quantity, and a negative quantity is a negative
 * value in every total that reads it; the write path refuses such a lot, and this is the
 * same promise made where a restore cannot be asked for one. Zero is a real answer and not
 * a missing one: the lots say the line was sold out.
 */

/**
 * The line a lot belongs to: one account and one security.
 *
 * Not the security alone. The same ETF held on a PEA and on a securities account is two
 * lines with two lot histories, and a book keyed on the asset would credit each of them
 * with the other's lots: double the quantity on both, and a sale on one matched against
 * purchases made on the other.
 */
export const lotKey = (accountId: string, assetId: string): string => `${accountId} ${assetId}`;

/** A lot as the functions below read it. `amount` is the gross cost or the gross proceeds. */
export interface LotRow {
  accountId: string;
  /** Null on a lot that never resolved to a security, which a restored file can carry. */
  assetId: string | null;
  date: Date;
  side: string; // buy|sell
  quantity: { toString(): string };
  amount: { toString(): string };
}

/**
 * The signed lots of each line, in the order they were given: `+quantity` for a buy,
 * `-quantity` for a sell, keyed by line.
 *
 * The caller reads its rows `orderBy: { date: 'asc' }`, and the series inherits that order
 * because the walk below depends on it. A line absent from the map carries no lot at all,
 * which is the state where the stated figures stand; an entry summing to zero means the
 * lots say nothing is held, a different fact entirely.
 */
export function lotSeries(
  lots: Array<Pick<LotRow, 'accountId' | 'assetId' | 'date' | 'side' | 'quantity'>>,
): Map<string, Array<[number, Decimal]>> {
  const out = new Map<string, Array<[number, Decimal]>>();
  for (const lot of lots) {
    // A lot naming no security is on no line: it cannot be added to a quantity, and
    // skipping it here is what keeps it out of some other line's.
    if (!lot.assetId) continue;
    const key = lotKey(lot.accountId, lot.assetId);
    const arr = out.get(key) ?? [];
    const q = new Decimal(lot.quantity.toString());
    arr.push([lot.date.getTime(), lot.side === 'sell' ? q.neg() : q]);
    out.set(key, arr);
  }
  return out;
}

/** Where one line's lots leave it: what is held, what it cost, what selling has realized. */
export interface LotBook {
  /** Units held, never negative. */
  quantity: Decimal;
  /** What those units cost: the average-cost basis of what is left, fees apart. */
  cost: Decimal;
  /** Booked on every sale: proceeds minus the average cost of the units sold. */
  realized: Decimal;
}

/**
 * The average-cost book of every line, walked once in date order.
 *
 * A buy adds its quantity and its gross cost. A sale books `proceeds - avgCost x sold`,
 * where `avgCost` is the running cost over the running quantity before the sale, then
 * takes the same proportion out of both. A sale with nothing held before it contributes
 * nothing rather than a gain out of thin air, and a sale larger than what is held is
 * capped at what is held with its proceeds prorated, which is the defence against a
 * restored file whose lots do not add up.
 *
 * `lots` must be ordered by date: an average cost depends on what came before it, so a
 * walk over shuffled rows would book a different gain for the same portfolio.
 */
export function lotBooks(lots: LotRow[]): Map<string, LotBook> {
  const books = new Map<string, LotBook>();
  for (const lot of lots) {
    if (!lot.assetId) continue;
    const key = lotKey(lot.accountId, lot.assetId);
    const book =
      books.get(key) ??
      ({
        quantity: new Decimal(0),
        cost: new Decimal(0),
        realized: new Decimal(0),
      } satisfies LotBook);
    books.set(key, book);
    const qty = new Decimal(lot.quantity.toString());
    const amount = new Decimal(lot.amount.toString());
    if (lot.side !== 'sell') {
      book.quantity = book.quantity.plus(qty);
      book.cost = book.cost.plus(amount);
      continue;
    }
    if (book.quantity.lte(0)) continue; // nothing held to sell against
    const sold = Decimal.min(qty, book.quantity);
    if (sold.lte(0)) continue;
    const avgCost = book.cost.div(book.quantity); // safe: quantity > 0 here
    const proceeds = sold.equals(qty) ? amount : amount.div(qty).mul(sold);
    book.realized = book.realized.plus(proceeds.minus(avgCost.mul(sold)));
    book.cost = book.cost.minus(avgCost.mul(sold));
    book.quantity = book.quantity.minus(sold);
    if (book.quantity.lte(0)) {
      book.quantity = new Decimal(0);
      book.cost = new Decimal(0);
    }
  }
  return books;
}

/** What a held line is worth counting, and whether the lots or the reader answered. */
export interface HeldPosition {
  quantity: Decimal;
  /** What the held units cost. Null only on a line with no lot whose amount was never stated. */
  costBasis: Decimal | null;
  /** True when the lots answered, so the screen can say the figures are no longer typed. */
  fromLots: boolean;
}

/** One line's quantity and cost: its lots when it carries any, the stated pair otherwise. */
export function heldPosition(
  holding: {
    accountId: string;
    assetId: string;
    quantity: { toString(): string };
    costBasis: { toString(): string } | null;
  },
  books: Map<string, LotBook>,
): HeldPosition {
  const book = books.get(lotKey(holding.accountId, holding.assetId));
  if (!book) {
    return {
      quantity: new Decimal(holding.quantity.toString()),
      costBasis: holding.costBasis === null ? null : new Decimal(holding.costBasis.toString()),
      fromLots: false,
    };
  }
  return { quantity: book.quantity, costBasis: book.cost, fromLots: true };
}

/**
 * One line's quantity as the dates advance: the lots up to `t`, added as they are passed.
 *
 * The position in the series only moves forward, so a walk over D dates costs one pass
 * over the lots instead of one scan per date. It must be called with non-decreasing `t`,
 * which is what every caller does.
 *
 * The running sum is kept exactly, and only the answer is floored at zero: a line that a
 * bad restore oversold at some date reads as held in nothing that day rather than in a
 * negative quantity, and a later buy still brings it back to the right figure.
 */
export function lotAccumulator(series: Array<[number, Decimal]>): (t: number) => Decimal {
  let i = 0;
  let sum = new Decimal(0);
  return (t: number) => {
    while (i < series.length && series[i]![0] <= t) sum = sum.plus(series[i++]![1]);
    return sum.isNegative() ? new Decimal(0) : sum;
  };
}
