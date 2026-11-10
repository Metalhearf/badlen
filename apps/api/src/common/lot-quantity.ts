import { Decimal } from 'decimal.js';
import type { Prisma } from '../generated/prisma/client';

// A line with lots is answered by them; one without keeps its stated figures, which nothing
// here overwrites, so deleting the last lot restores them. A quantity is never negative.

/** The line a lot belongs to: one account and one security. */
export const lotKey = (accountId: string, assetId: string): string => `${accountId} ${assetId}`;

/** A total order: an average cost depends on what came before, and a restore ties on date and createdAt. */
const LOT_ORDER = [{ date: 'asc' as const }, { createdAt: 'asc' as const }, { id: 'asc' as const }];

/** The same total order newest first, for the reads that list the last orders passed. */
const LOT_ORDER_DESC = [
  { date: 'desc' as const },
  { createdAt: 'desc' as const },
  { id: 'desc' as const },
];

/** `walk` for a running figure, `newest` for a stable `take`, `unordered` for sums and counts only. */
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

/** The one read of the lot table: the order decides cost basis and realized gain (`lot-order.test.ts`). */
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
 * Which way a lot moves: `+1` for a buy, `-1` for a sell. Anything but `sell` is a buy, so
 * a restored row with an empty side adds units rather than silently taking them away.
 */
export function lotSign(side: string): 1 | -1 {
  return side === 'sell' ? -1 : 1;
}

/** The side as the response types name it, with `lotSign`'s default. */
export function lotSide(side: string): 'buy' | 'sell' {
  return lotSign(side) === -1 ? 'sell' : 'buy';
}

export function signedQuantity(lot: { side: string; quantity: { toString(): string } }): Decimal {
  return new Decimal(lot.quantity.toString()).mul(lotSign(lot.side));
}

/** `abs()`: a restored file can carry a negative amount on a sale. */
export function signedAmount(lot: { side: string; amount: { toString(): string } }): Decimal {
  return new Decimal(lot.amount.toString()).abs().mul(lotSign(lot.side));
}

/** A lot as the functions below read it. `amount` is the gross cost or the gross proceeds. */
export interface LotRow {
  accountId: string;
  /** Null on a lot that never resolved to a security, which a restored file can carry. */
  assetId: string | null;
  /** Selected only by the realized-gain read (see `bookKey`). */
  isin?: string | null;
  date: Date;
  side: string;
  quantity: { toString(): string };
  /** What the order really cost or brought in; quantity times unit price need not agree with it. */
  amount: { toString(): string };
  /** Brokerage, null when unstated; outside `amount`, since a fee is not what the units cost. */
  fee?: { toString(): string } | null;
}

/** The signed lots of each line, in the caller's date order; absent means no lot, zero means sold out. */
export function lotSeries(
  lots: Array<Pick<LotRow, 'accountId' | 'assetId' | 'date' | 'side' | 'quantity'>>,
): Map<string, Array<[number, Decimal]>> {
  const out = new Map<string, Array<[number, Decimal]>>();
  for (const lot of lots) {
    if (!lot.assetId) continue;
    const key = lotKey(lot.accountId, lot.assetId);
    const arr = out.get(key) ?? [];
    arr.push([lot.date.getTime(), signedQuantity(lot)]);
    out.set(key, arr);
  }
  return out;
}

/** Where one line's lots leave it. */
export interface LotBook {
  quantity: Decimal;
  /** Average-cost basis of what is left, fees apart. */
  cost: Decimal;
  realized: Decimal;
  /** Cumulative brokerage; null while no lot states one, since unknown is not free. */
  fees: Decimal | null;
  /** True while a lot of the line states no fee, so `fees` covers only some orders. */
  feesIncomplete: boolean;
}

/** An unresolved lot still realized a gain, so it gets an isin book only the realized total reads. */
function bookKey(lot: LotRow): string | null {
  if (lot.assetId) return lotKey(lot.accountId, lot.assetId);
  return lot.isin ? `${lot.accountId} isin:${lot.isin}` : null;
}

/**
 * The average-cost book of every line; `lots` must arrive in `LOT_ORDER`. A sale larger than
 * what is held is capped, proceeds prorated, against restored lots that do not add up.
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
    // Before every early exit below: a fee is paid whether or not the order adds up.
    if (lot.fee != null) {
      book.fees = (book.fees ?? new Decimal(0)).plus(new Decimal(lot.fee.toString()));
    } else {
      book.feesIncomplete = true;
    }
    const qty = new Decimal(lot.quantity.toString());
    // As `signedAmount`: a restored sale may carry its amount negative.
    const amount = new Decimal(lot.amount.toString()).abs();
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

/** A held line's figures, and whether the lots or the reader answered. */
export interface HeldPosition {
  quantity: Decimal;
  /** What the held units cost. Null only on a line with no lot whose amount was never stated. */
  costBasis: Decimal | null;
  /** Null when nothing establishes it (see `heldFees`). */
  fees: Decimal | null;
  fromLots: boolean;
  /** True once one lot states a fee; a typed fee is then refused, so the screen hides the box. */
  feesFromLots: boolean;
}

/**
 * The lots' fees when every lot states one, the typed total when none does, null otherwise:
 * the typed total may already include some lots, so the two neither replace nor add.
 */
export function heldFees(
  holding: { accountId: string; assetId: string; feesTotal?: { toString(): string } | null },
  books: Map<string, LotBook>,
): Decimal | null {
  const book = books.get(lotKey(holding.accountId, holding.assetId));
  if (book?.fees != null) return book.feesIncomplete ? null : book.fees;
  return holding.feesTotal == null ? null : new Decimal(holding.feesTotal.toString());
}

/**
 * One line's quantity, cost and fees: its lots when it carries any, the stated set otherwise.
 * On a wallet read off a chain the chain says how many are held, the lots only their average cost.
 */
export function heldPosition(
  holding: {
    accountId: string;
    assetId: string;
    quantity: { toString(): string };
    costBasis: { toString(): string } | null;
    feesTotal?: { toString(): string } | null;
  },
  books: Map<string, LotBook>,
  chainRead = false,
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
  if (chainRead) {
    const quantity = new Decimal(holding.quantity.toString());
    const costBasis = book.quantity.gt(0) ? book.cost.div(book.quantity).mul(quantity) : null;
    return { quantity, costBasis, fees, fromLots: false, feesFromLots };
  }
  return { quantity: book.quantity, costBasis: book.cost, fees, fromLots: true, feesFromLots };
}

/** One line's quantity as non-decreasing `t` advances, floored at zero like `lotBooks`. */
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
