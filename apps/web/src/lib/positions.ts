import type { EditableHolding } from '../components/HoldingRepairForm';
import type { PositionLot } from '../components/LotsEditor';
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
  weight: number;
  gainAbs: number | null;
  gainPct: number | null;
  feesTotal: number | null;
  spark: number[];
  // The stored values the correction form starts from, never the rounded ones above.
  editable: EditableHolding;
}

/**
 * A dated order on a security: a buy or a sell lot, the same row the lot history
 * of a line shows. Not a cash movement — a deposit, a withdrawal, a dividend are
 * transactions on an account, with a signed euro amount, and they are the
 * Transactions page. `amount` below is the gross cost or the gross proceeds of an
 * order, always positive, with the direction in `side`.
 */
export interface Movement {
  date: string;
  side: 'buy' | 'sell';
  /** Null when the lot named no security at all, which a restored file can do. */
  name: string | null;
  accountName: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

/**
 * GET /positions/:id: everything about one line that the list above does not carry.
 *
 * Read from two screens now, which is why the shape is declared here rather than beside
 * either of them: the detail of a line on /positions draws the rebuilt curve and marks
 * the orders on it, and the panel of that same line on its account's sheet draws the
 * thread of those orders. Two declarations would be two chances to disagree about what
 * the route answers.
 */
export interface PositionDetail {
  history: { date: string; value: number }[];
  lots: PositionLot[];
}

export interface PositionsData {
  // realized and total are null when no dated lot is on file: unknown, not zero.
  summary: { unrealized: number; realized: number | null; total: number | null };
  positions: PositionRow[];
  /** The ten most recent orders, newest first. Empty for most readers. */
  movements: Movement[];
  pricing: Pricing;
}

/** A quantity of shares or coins: up to 4 decimals, in the reader's punctuation. */
export function formatQty(q: number): string {
  return formatNumber(q, { maxDecimals: 4 });
}
