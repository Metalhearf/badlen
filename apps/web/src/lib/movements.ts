import { MOVEMENTS_PAGE_SIZE, type BalanceChangeKind } from '@badlen/shared';
import { formatMonthYear } from './goalDates';

/** One operation as GET /transactions returns it, and as the dialog and the ledger read it. */
export interface TxRow {
  id: string;
  date: string;
  amount: string;
  label: string;
  type: string | null;
  accountId: string;
  accountName: string;
  categoryId: string | null;
  fee?: string | null;
  tax?: string | null;
  /** The reader's own annotation on the row, or null when they wrote none. */
  note?: string | null;
}

/**
 * What `GET /movements` answers, and how a perimeter is asked for.
 *
 * The three kinds are one union with a `kind` on it rather than three lists, because the
 * screen draws them in one calendar and three arrays would have to be interleaved by
 * whoever drew them.
 */

/**
 * A cash flow of the perimeter. `TxRow` and not a shape of its own, so the operation's own
 * edit dialog can be opened on a movement without a second fetch and without a second idea
 * of what an operation is.
 */
export interface CashMovement extends TxRow {
  kind: 'transaction';
  currency: string;
  /** Named rather than only filed, since this list has no category dropdown of its own. */
  categoryName: string | null;
}

/** A dated order on a security: so many units at such a price, on such a day. */
export interface LotMovement {
  kind: 'lot';
  id: string;
  date: string;
  /** Null on an order that resolved to no security, which a restored file can carry. */
  label: string | null;
  /** Gross and unsigned, as the column stores it: a purchase is not money gone. */
  amount: string;
  accountId: string;
  accountName: string;
  side: 'buy' | 'sell';
  quantity: string;
  unitPrice: string;
  fee: string | null;
  /** The held line this order belongs to, which is where it is corrected. */
  holdingId: string | null;
  /**
   * Percent since this purchase, against the last euro price known for the security.
   * Null on a sale, on a line quoted in another currency, and on one nothing prices.
   */
  perfSince: number | null;
}

/**
 * What one account's balance did between two of the days somebody typed it on.
 *
 * Nothing stores a step: it is the difference between a balance and the one before it, and
 * `id` is the balance it ends on, which is what the qualification is written against.
 *
 * No `label`: what this row is called is a sentence in the reader's language, decided from
 * `changeKind` and the direction of `amount`, and a label sent from the server would be a
 * French word printed to an English reader.
 */
export interface BalanceMovement {
  kind: 'balance';
  id: string;
  date: string;
  /** The day the step opens on: the previous balance's day. */
  fromDate: string;
  /** Signed: what the balance did. Negative is a balance that fell. */
  amount: string;
  /** The two figures the difference is a difference of. */
  from: string;
  to: string;
  accountId: string;
  accountName: string;
  /** What the reader said this step was, or null while nobody has said. */
  changeKind: BalanceChangeKind | null;
}

export type Movement = CashMovement | LotMovement | BalanceMovement;

/** One calendar month of movements, newest first inside it. */
export interface MovementMonth {
  /** `2026-05`. Named on screen in the reader's own language, never sent as a label. */
  month: string;
  movements: Movement[];
  /** The net of the month's cash flows, or null when it holds none. */
  cashNet: string | null;
  /** What the month's orders put into positions, sales deducted; null when it holds none. */
  invested: string | null;
  /** The part of `invested` on lines deleted since; null when none. */
  onDeletedLines: string | null;
  /** What the month's steps earned, counting only the qualified ones; null when none. */
  earned: string | null;
}

export interface MovementsAnswer {
  months: MovementMonth[];
  /**
   * Every movement the perimeter holds, whether it came back or not. What lets the screen
   * say its oldest month may be a partial one instead of drawing it as a finished month.
   */
  total: number;
}

/**
 * The address of one perimeter's movements. The ids are joined rather than repeated, so
 * the react-query key that identifies the request is one string. `limit` is always sent,
 * since the page raises it to ask for more history.
 */
export function movementsQuery(accountIds: readonly string[], limit: number): string {
  const params = new URLSearchParams({ accounts: accountIds.join(','), limit: String(limit) });
  return `/movements?${params.toString()}`;
}

/** How much history the tab opens on, and the step it grows by when the reader asks. */
export const MOVEMENTS_STEP = MOVEMENTS_PAGE_SIZE;

/**
 * A month as a heading: `2026-05` becomes `Mai 2026`.
 *
 * Through `formatMonthYear`, which is the one place this app turns a month into words, and
 * capitalised afterwards. French writes months in lower case mid-sentence and Intl obeys,
 * but this is a heading standing on its own line: `mai 2026` above a list reads as a
 * fragment of a sentence that never comes. Nothing else about the words is touched, so the
 * reader's language decides everything except the first letter.
 */
export function monthHeading(month: string): string {
  const words = formatMonthYear(new Date(`${month}-01T00:00:00.000Z`));
  return words.charAt(0).toUpperCase() + words.slice(1);
}
