import { Decimal } from 'decimal.js';
import type { Prisma } from '../generated/prisma/client';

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
 * - a line carrying no lot keeps the quantity, the amount and the fees that were stated, so
 *   nothing changes for anybody who never wanted to type a lot;
 * - a line carrying at least one is held in the signed sum of its lots, cost what the
 *   average-cost walk of those lots says its remaining units cost, and has paid what those
 *   lots say in brokerage;
 * - nothing here writes to any stated column, so deleting the last lot hands the line
 *   back to all three, exactly as they were typed.
 *
 * The fees are the same decision one step out, and they were the last figure still read off
 * the form while a lot table sat above it: a lot carries the fee paid on that one order,
 * the sum of them was printed over the lot table, and the cost-of-ownership page went on
 * adding up a separate hand-typed column. Two totals of the reader's fees, on two screens,
 * with nothing saying which one counted.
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

/**
 * The order every read of the lot table asks the database for, and the reason it has three
 * keys instead of two.
 *
 * An average cost depends on what came before it, so the walks below answer a different
 * figure for a different order of the same lots. `date` alone leaves every same-day lot
 * free, and `date, createdAt` still leaves the ones written in one statement free: a
 * restore, an import and a seed all stamp their rows with a single `createdAt`. A real
 * portfolio has such a day -- two sells and a buy of one coin, same date, same millisecond
 * -- and there the database returns whichever order its scan happens to produce, so the
 * cost basis, the realized gain and the unrealized gain of that line each had two possible
 * values with nothing in the product choosing between them.
 *
 * `id` closes it. Not because a cuid means anything about when an order was passed, but
 * because an arbitrary tie has to be broken the same way on every read: two screens reading
 * one line have to describe one history, and the same screen twice has to as well.
 *
 * No caller names this constant. Every read of the lot table goes through `readLots`
 * below, which is where the choice between the two orders and the choice to ask for
 * neither are made, each with its reason written out.
 */
const LOT_ORDER = [{ date: 'asc' as const }, { createdAt: 'asc' as const }, { id: 'asc' as const }];

/** The same total order newest first, for the reads that list the last orders passed. */
const LOT_ORDER_DESC = [
  { date: 'desc' as const },
  { createdAt: 'desc' as const },
  { id: 'desc' as const },
];

/**
 * How a read of the lot table is ordered, and the three answers there are.
 *
 * - `walk`: the rows will be walked into a running figure, so they arrive in `LOT_ORDER`.
 * - `newest`: the last orders passed, so they arrive in `LOT_ORDER_DESC`. A `take` cuts
 *   such a list, and a tie left open at the cut shows a different order on two loads of
 *   one page, which is why it is the total order reversed and not `date` alone.
 * - `unordered`: the rows will be summed or counted, and a sum does not depend on the
 *   order its terms arrive in. Asking the database to sort them would be work nobody
 *   reads. A read that grows a walk out of its rows has to stop saying this.
 */
export type LotReadOrder = 'walk' | 'newest' | 'unordered';

/** Just enough of the Prisma client to read the lot table, so a test can stand in for it. */
export interface LotTable {
  trade: {
    findMany(args: {
      where: Prisma.TradeWhereInput;
      orderBy?: Prisma.TradeOrderByWithRelationInput[];
      take?: number;
      select?: Prisma.TradeSelect;
    }): Promise<unknown[]>;
  };
}

/**
 * The one read of the lot table.
 *
 * Thirteen `prisma.trade.findMany` calls stood in ten services, nine of them repeating
 * `orderBy: LOT_ORDER` and four deliberately silent about the order, with the reason for
 * the silence written in a test that read the sources rather than beside the call. The
 * order a line's lots are walked in decides its cost basis and its realized gain (see
 * `LOT_ORDER` above and `lot-order.test.ts`), so it is not a per-call decision: a read
 * names what it is going to do with the rows and gets the order that goes with it.
 *
 * `where` and `select` stay the caller's, because what a page needs of a lot really is its
 * own business; the order is not.
 */
export async function readLots<S extends Prisma.TradeSelect | undefined = undefined>(
  db: LotTable,
  args: { where: Prisma.TradeWhereInput; order: LotReadOrder; select?: S; take?: number },
): Promise<Prisma.TradeGetPayload<{ select: S }>[]> {
  const rows = await db.trade.findMany({
    where: args.where,
    ...(args.order === 'unordered'
      ? {}
      : { orderBy: args.order === 'walk' ? LOT_ORDER : LOT_ORDER_DESC }),
    ...(args.take === undefined ? {} : { take: args.take }),
    ...(args.select === undefined ? {} : { select: args.select }),
  });
  return rows as Prisma.TradeGetPayload<{ select: S }>[];
}

/**
 * Which way a lot moves: `+1` for a buy, `-1` for a sell.
 *
 * `side === 'sell' ? -1 : 1` was written out eleven times in seven files, on quantities
 * and on amounts alike. The default matters as much as the test: anything that is not the
 * word `sell` is a purchase, so a row a restore left with an empty side adds units rather
 * than silently taking them away.
 */
export function lotSign(side: string): 1 | -1 {
  return side === 'sell' ? -1 : 1;
}

/** The two sides a lot can be on, as a value the response types name. Same default rule. */
export function lotSide(side: string): 'buy' | 'sell' {
  return lotSign(side) === -1 ? 'sell' : 'buy';
}

/** One lot's quantity, signed: what it adds to the line, or takes out of it. */
export function signedQuantity(lot: { side: string; quantity: { toString(): string } }): Decimal {
  return new Decimal(lot.quantity.toString()).mul(lotSign(lot.side));
}

/**
 * One lot's money, signed: a buy is money in, a sale is money out.
 *
 * The stored amount is unsigned on both, and its absolute value is taken here because a
 * restored file can carry a negative one: a sale written `-100` would otherwise come back
 * out as money in.
 */
export function signedAmount(lot: { side: string; amount: { toString(): string } }): Decimal {
  return new Decimal(lot.amount.toString()).abs().mul(lotSign(lot.side));
}

/** A lot as the functions below read it. `amount` is the gross cost or the gross proceeds. */
export interface LotRow {
  accountId: string;
  /** Null on a lot that never resolved to a security, which a restored file can carry. */
  assetId: string | null;
  /**
   * What such a lot still names its security by. Selected only by the read that answers the
   * realized gain (see `bookKey`); everywhere else it is absent and an unresolved lot is
   * simply skipped, which is what a quantity has to do with it.
   */
  isin?: string | null;
  date: Date;
  side: string; // buy|sell
  quantity: { toString(): string };
  /**
   * What the order really cost or really brought in, and the only column a cost basis is
   * built from.
   *
   * Not the same thing as the quantity times the unit price, and the difference is not
   * theoretical: thirty-one crypto buys of a real portfolio carry an amount 8.70 above
   * that product in total, up to 2.16 on one order, because the exchange booked what left
   * the account while the unit price it also recorded was the market's. The write path
   * derives the amount from the pair, so a lot typed in the product always agrees with
   * itself; a lot that arrived by restore or by import need not, and there the amount is
   * the money and the unit price is the quote.
   */
  amount: { toString(): string };
  /**
   * What that one order cost in brokerage, null when the reader stated nothing. Outside
   * `amount`, which is quantity times unit price: a fee is not part of what the units cost,
   * and the cost basis below leaves it out for that reason.
   */
  fee?: { toString(): string } | null;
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
    arr.push([lot.date.getTime(), q.mul(lotSign(lot.side))]);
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
  /**
   * Brokerage paid on the line's orders, buys and sells alike: cumulative, so a sale that
   * emptied the line keeps the fee it cost. Null while no lot has stated one, which is not
   * a zero: it says the orders on file are silent about their fees, and a line whose fees
   * were never typed anywhere has to keep reading as unknown rather than as free.
   */
  fees: Decimal | null;
}

/**
 * The book a lot is walked into, or null when it belongs to none.
 *
 * A held line is an account and a security, and that is the key of every book a holding can
 * be looked up in. A lot that never resolved to a security has no such key, and for a
 * quantity that is the end of it: there is no line to add units to, and `lotSeries` skips
 * it for that reason.
 *
 * A realized gain is not a quantity. A round trip whose security was never matched to an
 * `Asset` row -- an import that found no isin, a security sold out years ago -- is money the
 * reader really made or really lost, and skipping it books a page total that is short by
 * exactly that. Such lots are walked in a book of their own, keyed on the account and the
 * isin they still carry, in a namespace no `assetId` can collide with. No holding can look
 * that book up, so it reaches the realized total and nothing else: not a quantity, not a
 * cost basis, not a line's fees.
 *
 * A lot naming neither is on no book at all: nothing left says what it was a lot of.
 */
function bookKey(lot: LotRow): string | null {
  if (lot.assetId) return lotKey(lot.accountId, lot.assetId);
  return lot.isin ? `${lot.accountId} isin:${lot.isin}` : null;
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
 * `lots` must arrive in `LOT_ORDER`: an average cost depends on what came before it, so a
 * walk over shuffled rows would book a different gain for the same portfolio, and two lots
 * of one day left in whatever order a scan produced are shuffled rows.
 */
export function lotBooks(lots: LotRow[]): Map<string, LotBook> {
  const books = new Map<string, LotBook>();
  for (const lot of lots) {
    const key = bookKey(lot);
    if (key === null) continue;
    const book =
      books.get(key) ??
      ({
        quantity: new Decimal(0),
        cost: new Decimal(0),
        realized: new Decimal(0),
        fees: null,
      } satisfies LotBook);
    books.set(key, book);
    // Before every early exit below: a fee is paid whether or not the order it was paid on
    // adds up. A sale a bad restore left nothing to sell against still cost its brokerage.
    if (lot.fee != null) {
      book.fees = (book.fees ?? new Decimal(0)).plus(new Decimal(lot.fee.toString()));
    }
    const qty = new Decimal(lot.quantity.toString());
    const amount = new Decimal(lot.amount.toString());
    if (lotSign(lot.side) === 1) {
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
  /**
   * Brokerage paid on the line. Null only when neither source states anything: no lot of the
   * line carries a fee and no amount was typed on it either.
   */
  fees: Decimal | null;
  /** True when the lots answered, so the screen can say the figures are no longer typed. */
  fromLots: boolean;
  /**
   * The same thing for the fees alone, and it is not always `fromLots`.
   *
   * A lot always states a quantity and an amount and only sometimes states a fee, so a line
   * whose lots decide what it holds can still owe its fees to the column the reader typed.
   * The screens that stop offering a field once the lots answer need this one to know
   * whether the fee is such a field: told `fromLots`, they lock a box over a figure the
   * lots never gave, and the reader can no longer correct the only fee anybody stated.
   */
  feesFromLots: boolean;
}

/**
 * The brokerage one line has paid: the fees its lots state as soon as one of them states
 * any, the amount typed on the line otherwise.
 *
 * Its own function because the two callers that want nothing else from the line would
 * otherwise have to select a quantity and a cost basis to ask for a fee.
 *
 * The condition is that a lot *states* a fee, not that a lot exists, and the two are not
 * the same line of portfolios. A quantity or a cost basis is on every lot ever recorded,
 * so a line carrying lots always has a lot answer for those. A fee is a nullable column
 * an import fills only when its file had one: broker statements and platform exports
 * routinely carry the order without its brokerage, and the reader then types what the
 * orders cost onto the line, which is the only place left to put it. Reading "this line
 * has lots" as "the lots answered about fees" turns that typed figure into nothing, on a
 * page whose whole subject is what the portfolio has cost. It is the case a real imported
 * portfolio is normally in, and the case the demonstration seed is in on every one of its
 * lines.
 *
 * What the rule protects against is two sources naming the same euros: as soon as one lot
 * states a fee, the lots answer alone and the typed column stops being read, exactly as it
 * does for the quantity and the cost basis. A lot stating `0` is stating a fee, and is
 * therefore an answer: an order that cost nothing is a fact about the order, not silence.
 */
export function heldFees(
  holding: { accountId: string; assetId: string; feesTotal?: { toString(): string } | null },
  books: Map<string, LotBook>,
): Decimal | null {
  const book = books.get(lotKey(holding.accountId, holding.assetId));
  if (book?.fees != null) return book.fees;
  return holding.feesTotal == null ? null : new Decimal(holding.feesTotal.toString());
}

/** One line's quantity, cost and fees: its lots when it carries any, the stated set otherwise. */
export function heldPosition(
  holding: {
    accountId: string;
    assetId: string;
    quantity: { toString(): string };
    costBasis: { toString(): string } | null;
    feesTotal?: { toString(): string } | null;
  },
  books: Map<string, LotBook>,
): HeldPosition {
  const fees = heldFees(holding, books);
  const book = books.get(lotKey(holding.accountId, holding.assetId));
  const feesFromLots = book?.fees != null;
  if (!book) {
    return {
      quantity: new Decimal(holding.quantity.toString()),
      costBasis: holding.costBasis === null ? null : new Decimal(holding.costBasis.toString()),
      fees,
      fromLots: false,
      feesFromLots,
    };
  }
  return { quantity: book.quantity, costBasis: book.cost, fees, fromLots: true, feesFromLots };
}

/**
 * One line's quantity as the dates advance: the lots up to `t`, added as they are passed.
 *
 * The position in the series only moves forward, so a walk over D dates costs one pass
 * over the lots instead of one scan per date. It must be called with non-decreasing `t`,
 * which is what every caller does.
 *
 * The quantity is floored at zero as the lots are passed, and not once at the answer.
 * The distinction only shows on a line whose lots do not add up -- a restore, or an
 * order typed twice -- and there it is the whole difference between two figures of one
 * holding. Selling fifteen units of a line holding ten sells the ten there are, exactly
 * as `lotBooks` above sells them, so a later purchase of five leaves five held on both
 * walks. Carrying the missing five forward instead would have that purchase pay off a
 * debt of units that never existed, and the line would read as five on the accounts
 * screen, which values it through `lotBooks`, and as nothing on its own curve, which
 * values it through here. The two walks are one line's quantity and have to answer once.
 */
export function lotAccumulator(series: Array<[number, Decimal]>): (t: number) => Decimal {
  let i = 0;
  let held = new Decimal(0);
  return (t: number) => {
    while (i < series.length && series[i]![0] <= t) {
      held = held.plus(series[i++]![1]);
      if (held.isNegative()) held = new Decimal(0);
    }
    return held;
  };
}
