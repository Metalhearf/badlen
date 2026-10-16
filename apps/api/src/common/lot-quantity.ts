import { Decimal } from 'decimal.js';
import type { Prisma } from '../generated/prisma/client';

/**
 * What a held line is really made of, when two accounts of it exist side by side.
 *
 * A reader states a quantity and an amount invested when they add a line, and records
 * dated lots when they want that line's history back. Both are hand-typed and neither is
 * derived from the other, so the moment both exist one security carries two quantities
 * and two costs. The rule is that the lots decide, and about everything at once:
 *
 * - a line carrying no lot keeps the quantity, the amount and the fees that were stated;
 * - a line carrying at least one is held in the signed sum of its lots and cost what the
 *   average-cost walk says its remaining units cost, and has paid what those lots say in
 *   brokerage once every one of them says it (`heldFees`);
 * - nothing here writes to a stated column, so deleting the last lot hands the line back
 *   to all three exactly as they were typed.
 *
 * The realized gain comes from that same book, and has to: a cost basis walked one way
 * and a realized gain walked another would put two answers on one screen again.
 *
 * A quantity is never answered negative, because a negative quantity is a negative value
 * in every total that reads it and a restore can carry more sells than buys. Zero is a
 * real answer: the lots say the line was sold out.
 */

/**
 * The line a lot belongs to: one account and one security, not the security alone. The
 * same ETF held on a PEA and on a securities account is two lines, and a book keyed on
 * the asset would credit each with the other's lots.
 */
export const lotKey = (accountId: string, assetId: string): string => `${accountId} ${assetId}`;

/**
 * The order every read of the lot table asks the database for, and why it has three keys.
 *
 * An average cost depends on what came before it, so a different order of the same lots
 * answers a different figure. `date` alone leaves every same-day lot free, and
 * `date, createdAt` still leaves free the ones a restore, an import or a seed wrote in one
 * statement with a single `createdAt`; there the scan decides, so one line's cost basis,
 * realized gain and unrealized gain each had two possible values.
 *
 * `id` closes it, not because a cuid says when an order was passed but because an
 * arbitrary tie has to be broken the same way on every read.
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
 * A `prisma.trade.findMany` per service means every one of them repeating
 * `orderBy: LOT_ORDER`, or being silent about the order with the reason written somewhere
 * other than beside the call. The order a line's lots are walked in decides its cost basis
 * and its realized gain (see `LOT_ORDER` above and `lot-order.test.ts`), so it is not a
 * per-call decision: a read names what it is going to do with the rows and gets the order
 * that goes with it.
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
 * Written out at the call site, `side === 'sell' ? -1 : 1` spreads over quantities and
 * amounts alike. The default matters as much as the test: anything that is not the word
 * `sell` is a purchase, so a row a restore left with an empty side adds units rather than
 * silently taking them away.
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
   * What such a lot still names its security by. Selected only by the read that answers
   * the realized gain (see `bookKey`); everywhere else an unresolved lot is skipped.
   */
  isin?: string | null;
  date: Date;
  side: string; // buy|sell
  quantity: { toString(): string };
  /**
   * What the order really cost or really brought in, and the only column a cost basis is
   * built from.
   *
   * Not the quantity times the unit price: an exchange books what left the account while
   * recording the market's unit price, so the two differ on a real statement. The write
   * path derives the amount from the pair, so a lot typed here agrees with itself; a lot
   * that arrived by restore or import need not, and there the amount is the money and the
   * unit price is the quote.
   */
  amount: { toString(): string };
  /**
   * What that one order cost in brokerage, null when the reader stated nothing. Outside
   * `amount`, because a fee is not part of what the units cost.
   */
  fee?: { toString(): string } | null;
}

/**
 * The signed lots of each line, in the order they were given: `+quantity` for a buy,
 * `-quantity` for a sell, keyed by line. The series inherits the caller's date order,
 * because the walk below depends on it.
 *
 * A line absent from the map carries no lot, which is where the stated figures stand; an
 * entry summing to zero means the lots say nothing is held, a different fact.
 */
export function lotSeries(
  lots: Array<Pick<LotRow, 'accountId' | 'assetId' | 'date' | 'side' | 'quantity'>>,
): Map<string, Array<[number, Decimal]>> {
  const out = new Map<string, Array<[number, Decimal]>>();
  for (const lot of lots) {
    // A lot naming no security is on no line, and skipping it here keeps it out of
    // another line's quantity.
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
   * emptied the line keeps the fee it cost. Null and not zero while no lot states one,
   * because a line whose fees were never typed reads as unknown rather than as free.
   */
  fees: Decimal | null;
  /**
   * True while a lot of the line states no fee, which is what keeps `fees` from being the
   * line's brokerage: it is then the brokerage of some of its orders and nothing says what
   * the others cost.
   */
  feesIncomplete: boolean;
}

/**
 * The book a lot is walked into, or null when it belongs to none.
 *
 * A held line is an account and a security, and a lot that never resolved to one has no
 * such key: for a quantity that is the end of it.
 *
 * A realized gain is not a quantity. A round trip on a security never matched to an
 * `Asset` row is money the reader really made or lost, so those lots get a book of their
 * own, keyed on the account and the isin they still carry, in a namespace no `assetId`
 * collides with. No holding can look it up, so it reaches the realized total and nothing
 * else.
 *
 * A lot naming neither is on no book: nothing left says what it was a lot of.
 */
function bookKey(lot: LotRow): string | null {
  if (lot.assetId) return lotKey(lot.accountId, lot.assetId);
  return lot.isin ? `${lot.accountId} isin:${lot.isin}` : null;
}

/**
 * The average-cost book of every line, walked once in date order.
 *
 * A buy adds its quantity and its gross cost. A sale books `proceeds - avgCost x sold`,
 * then takes the same proportion out of both. A sale with nothing held before it
 * contributes nothing rather than a gain out of thin air, and one larger than what is
 * held is capped with its proceeds prorated, which is the defence against a restored file
 * whose lots do not add up.
 *
 * `lots` must arrive in `LOT_ORDER`, or the same portfolio books a different gain.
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
        feesIncomplete: false,
      } satisfies LotBook);
    books.set(key, book);
    // Before every early exit below: a fee is paid whether or not the order adds up. A
    // sale a bad restore left nothing to sell against still cost its brokerage.
    if (lot.fee != null) {
      book.fees = (book.fees ?? new Decimal(0)).plus(new Decimal(lot.fee.toString()));
    } else {
      book.feesIncomplete = true;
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
   * Brokerage paid on the line, or null when nothing establishes it: neither source states
   * anything, or the lots state it for some of the orders only (see `heldFees`).
   */
  fees: Decimal | null;
  /** True when the lots answered, so the screen can say the figures are no longer typed. */
  fromLots: boolean;
  /**
   * The same for the fees alone, which is not always `fromLots`: a lot always states a
   * quantity and an amount and only sometimes a fee, so a line whose lots decide what it
   * holds can still owe its fees to the typed column. Without this, a screen locks the box
   * over a figure the lots never gave and the reader cannot correct it.
   *
   * True as soon as one lot states a fee, which is wider than the condition under which
   * `fees` is answered: with the orders half stated the typed column is not the line's
   * brokerage either, and the write that would store one is refused (accounts.service.ts).
   * A box offered over a value nothing reads is the trap this flag exists to close.
   */
  feesFromLots: boolean;
}

/**
 * The brokerage one line has paid: the fees of its lots when every one of them states a
 * fee, the amount typed on the line when none does, and nothing when some do and some do
 * not. Its own function so a caller wanting nothing else from the line need not select a
 * quantity and a cost basis to ask for a fee.
 *
 * The condition is that the lots state a fee, not that a lot exists. A quantity and a cost
 * basis are on every lot, so the lots answer for those as soon as there is one; a fee is a
 * nullable column an import fills only when its file had one, and broker statements
 * routinely carry the order without its brokerage, so the reader types what the orders
 * cost onto the line. Reading "this line has lots" as "the lots answered about fees" turns
 * that figure into nothing.
 *
 * Every lot and not one lot, which is the whole of the difference: recording one new order
 * with its fee onto a line whose older lots state none used to replace the line's
 * cumulative total with the price of that single order, everywhere the figure is read.
 *
 * The two sources cannot be added either: the typed total is cumulative over a history
 * nothing dates, so adding the lots' fees to it counts again whatever of them it already
 * holds. Neither completes the other, and a total that is partly right is read as a total,
 * so that state answers unknown. The way out of it is the reader's: state a fee on every
 * order, or on none.
 *
 * A lot stating `0` is stating a fee: an order that cost nothing is a fact, not silence.
 */
export function heldFees(
  holding: { accountId: string; assetId: string; feesTotal?: { toString(): string } | null },
  books: Map<string, LotBook>,
): Decimal | null {
  const book = books.get(lotKey(holding.accountId, holding.assetId));
  if (book?.fees != null) return book.feesIncomplete ? null : book.fees;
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
 * The position only moves forward, so a walk over D dates costs one pass over the lots;
 * it must be called with non-decreasing `t`.
 *
 * The quantity is floored at zero as the lots are passed and not once at the answer. On a
 * line whose lots do not add up, selling fifteen units of a line holding ten sells the ten
 * there are, exactly as `lotBooks` does, so a later purchase of five leaves five held on
 * both walks. Carrying the missing five forward would have that purchase pay off a debt of
 * units that never existed, and the two walks are one line's quantity.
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
