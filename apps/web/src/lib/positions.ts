import type { EditableHolding } from '../components/HoldingRepairForm';
import type { Pricing } from '../components/PriceFreshness';
import { formatNumber } from './format';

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
  quantity: number;
  quantityFromLots: boolean;
  /** What the held units cost in total, and per unit. Both from the lots when there are any. */
  costBasis: number | null;
  costBasisUnit: number | null;
  // Null when no price is known for the security: the line cannot be valued, and
  // saying zero would read as a line that is worth nothing.
  price: number | null;
  value: number | null;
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
  gainAbs: number | null;
  gainPct: number | null;
  feesTotal: number | null;
  // Whether that brokerage is the lots' own sum or the amount typed on the line. Its own
  // flag beside `quantityFromLots`, because a lot states a fee only when whoever filed it
  // had one: a line whose lots decide what it holds can still owe its fees to the box.
  feesFromLots: boolean;
  spark: number[];
  // The stored values the correction form starts from, never the rounded ones above.
  editable: EditableHolding;
}

/**
 * One dated order of a line, as far as anything on this side still reads it.
 *
 * Two fields out of the nine the route sends, and that is the whole of it: the only thing
 * drawn from a lot here is the mark on the line's curve, which needs the day it happened
 * and whether it was a buy or a sell. The five figures a lot is made of are read from
 * `movements` instead, which is the answer the Transactions tab of a compte lists them
 * from, and its own `LotMovement` carries the stored Decimals its form prefills with.
 * Declaring the other seven would be a type nobody could delete on the evidence of the
 * sources. Not exported: `PositionDetail` below is the only thing that names it, and the
 * chart drawing the marks reads them off that answer.
 */
interface PositionLot {
  date: string;
  type: string; // buy|sell
}

/**
 * GET /positions/:id: everything about one line that the list above does not carry.
 *
 * Read by the panel a line opens, wherever that line is listed: its rebuilt curve, with
 * its orders marked on it as dots. Declared here rather than beside the panel because
 * the panel and the chart inside it are two components reading one answer, and two
 * declarations would be two chances to disagree about what the route sends.
 */
export interface PositionDetail {
  history: { date: string; value: number }[];
  lots: PositionLot[];
}

/**
 * What GET /positions answers with, as far as this app reads it.
 *
 * The route also sends `movements`, the ten newest dated orders, and nothing on this side
 * reads them any more: the card that did was the last thing on /positions, and the same
 * orders are listed by the Transactions tab of an account and of its category, from the
 * same Trade table, banded by month and uncapped. Declaring a field no screen consumes
 * would be a type nobody could delete on the evidence of the sources.
 */
export interface PositionsData {
  // realized and total are null when no dated lot is on file: unknown, not zero.
  summary: { unrealized: number; realized: number | null; total: number | null };
  positions: PositionRow[];
  pricing: Pricing;
}

/** A quantity of shares or coins: up to 4 decimals, in the reader's punctuation. */
export function formatQty(q: number): string {
  return formatNumber(q, { maxDecimals: 4 });
}
