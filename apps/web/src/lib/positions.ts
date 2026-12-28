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
  /** A chain token's `<chain>:<contract>`: its ticker is its contract's choice. */
  contract: string | null;
  kind: string;
  accountId: string;
  accountName: string;
  accountType: string;
  accountOpenedAt: string | null;
  // Decimal strings: a coin quantity's eighteen decimals do not survive a double.
  // `quantityFromLots` says whether the lots or the typed figure decide, for the screen.
  quantity: string;
  quantityFromLots: boolean;
  /** What the held units cost in total, and per unit. Both from the lots when there are any. */
  costBasis: string | null;
  costBasisUnit: string | null;
  // Null when no price is known, never zero.
  price: string | null;
  value: string | null;
  priceDate: string | null;
  // On a declared-dead line the price is null and the value a real zero.
  worthlessAt: string | null;
  // Non-euro quote currency: why this line has no price.
  quoteCurrency: string | null;
  // Share of the whole, unrounded (rounded once where shown); null with no denominator.
  weight: number | null;
  gainAbs: string | null;
  gainPct: number | null;
  feesTotal: string | null;
  // Whether the brokerage is the lots' or the typed amount: a lot states a fee only
  // sometimes.
  feesFromLots: boolean;
  spark: string[];
  // The stored values the correction form starts from, never the rounded ones above.
  editable: EditableHolding;
}

/** One dated order of a line, as GET /positions/:id lists it: amounts are in euros. */
interface PositionLot {
  id: string;
  date: string;
  type: string; // buy|sell
  quantity: number;
  unitPrice: number;
  /** Gross cost or proceeds, fee apart. */
  amount: number;
  /** The lot made from the figures typed on the line, not an order the reader placed. */
  opening: boolean;
}

/** GET /positions/:id: what the line's panel and its chart read beyond the list. */
export interface PositionDetail {
  history: { date: string; value: number }[];
  lots: PositionLot[];
}

/** What GET /positions answers, as read here; its `movements` is unused (the Mouvements tab). */
export interface PositionsData {
  // realized and total are null when no dated lot is on file: unknown, not zero.
  summary: { unrealized: string; realized: string | null; total: string | null };
  positions: PositionRow[];
  pricing: Pricing;
}

/** A quantity of shares or coins: up to 8 decimals, a satoshi, in the reader's punctuation. */
export function formatQty(q: string): string {
  return formatNumber(Number(q), { maxDecimals: 8 });
}
