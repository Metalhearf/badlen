import type { Pricing } from './provenance';
import { formatNumber } from './format';

/** The stored values of a held line, as the positions route hands them over. */
export interface EditableHolding {
  quantity: string;
  costBasis: string | null;
  feesTotal: string | null;
  ter: string | null;
  /** The day the line was declared worth nothing, null when it never was. */
  worthlessAt: string | null;
  /** The day the reader says the line entered the portfolio, null when unstated. */
  entryDate: string | null;
}

/** One line of GET /positions: a security held inside an account. */
export interface PositionRow {
  id: string;
  name: string;
  ticker: string | null;
  isin: string | null;
  kind: string;
  accountId: string;
  accountName: string;
  accountType: string;
  accountOpenedAt: string | null;
  // How many units are held, and whether that figure is the signed sum of the line's
  // dated lots or the quantity somebody typed. As soon as a lot exists the lots decide,
  // and the screen has to say so rather than let the number change on its own.
  // Decimal strings, like every amount and every quantity this route states: a quantity
  // of coins has eighteen decimals and a JSON number is a double, which drops the last
  // three of them.
  quantity: string;
  quantityFromLots: boolean;
  /** What the held units cost in total, and per unit. Both from the lots when there are any. */
  costBasis: string | null;
  costBasisUnit: string | null;
  // Null when no price is known for the security: the line cannot be valued, and
  // saying zero would read as a line that is worth nothing.
  price: string | null;
  value: string | null;
  priceDate: string | null;
  // The day the reader declared the line worth nothing, null when they never did.
  // On such a line there is no price and the value is a real zero: the only place
  // where a null price sits next to a value, because the amount is known.
  worthlessAt: string | null;
  // The currency the line is quoted in when it is not the euro, null otherwise. It
  // is the reason this line has no price: the quote exists and nothing converts it.
  quoteCurrency: string | null;
  // This line's share of what every line together is worth, unrounded: a percentage is
  // rounded once, where it is shown. Null when the lines are worth nothing together,
  // which is a book with no denominator rather than a line that weighs nothing.
  weight: number | null;
  gainAbs: string | null;
  gainPct: number | null;
  feesTotal: string | null;
  // Whether that brokerage is the lots' own sum or the amount typed on the line. Its own
  // flag beside `quantityFromLots`, because a lot states a fee only when whoever filed it
  // had one: a line whose lots decide what it holds can still owe its fees to the box.
  feesFromLots: boolean;
  spark: string[];
  // The stored values the correction form starts from, never the rounded ones above.
  editable: EditableHolding;
}

/**
 * One dated order of a line, as far as anything on this side still reads it: two fields
 * out of the nine the route sends, which is what the mark on the line's curve needs. The
 * figures a lot is made of are read from `movements` instead, whose `LotMovement` carries
 * the stored Decimals its form prefills with.
 */
interface PositionLot {
  date: string;
  type: string; // buy|sell
}

/**
 * GET /positions/:id: everything about one line that the list above does not carry, read
 * by the panel a line opens. Declared here rather than beside the panel, because the panel
 * and the chart inside it are two components reading one answer.
 */
export interface PositionDetail {
  history: { date: string; value: number }[];
  lots: PositionLot[];
}

/**
 * What GET /positions answers with, as far as this app reads it. The route also sends
 * `movements`, which nothing here reads: the same orders are listed by the Mouvements tab
 * of an account and of its category, banded by month and uncapped.
 */
export interface PositionsData {
  // realized and total are null when no dated lot is on file: unknown, not zero.
  summary: { unrealized: string; realized: string | null; total: string | null };
  positions: PositionRow[];
  pricing: Pricing;
}

/** A quantity of shares or coins: up to 4 decimals, in the reader's punctuation. */
export function formatQty(q: string): string {
  return formatNumber(Number(q), { maxDecimals: 4 });
}
