import { MOVEMENTS_PAGE_SIZE, type BalanceChangeKind } from '@badlen/shared';
import { formatMonthYear } from './goalDates';
import type { TransactionFilters } from './transactionFilters';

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

/** What `GET /movements` answers: one union with a `kind`, drawn in one calendar. */

/** A cash flow of the perimeter: a `TxRow`, so its own edit dialog opens with no second fetch. */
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
  /** The lot made from the figures typed on the line, not an order the reader placed. */
  opening: boolean;
  /** Percent since this purchase; null on a sale, a foreign quote, or an unpriced line. */
  perfSince: number | null;
}

/**
 * What one account's balance did between two typed days: the difference of two balances,
 * `id` being the one it ends on. No `label`: the row is named from `changeKind` in the
 * reader's language.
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
  /**
   * What the account's own operations between the two days add up to, when it holds any:
   * `amount` is then only what they do not explain. Null on an account with no operation.
   */
  explained: string | null;
  /** Whether the step still asks what it was, so that the return reading it can be known. */
  qualifiable: boolean;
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
  /** Every movement the perimeter holds, so the oldest month shown can be called partial. */
  total: number;
}

/**
 * The address of one perimeter's movements, ids joined so the query key is one string.
 * `limit` is always sent; the page raises it for more history. The search and filters go
 * to the server, which counts and sums the months from what matches.
 */
export function movementsQuery(
  accountIds: readonly string[],
  limit: number,
  filters: MovementFilters = {},
): string {
  const params = new URLSearchParams({ accounts: accountIds.join(','), limit: String(limit) });
  const q = filters.q?.trim();
  if (q) params.set('q', q);
  if (filters.uncategorized) params.set('uncategorized', 'true');
  else if (filters.categoryId) params.set('categoryId', filters.categoryId);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.direction) params.set('direction', filters.direction);
  return `/movements?${params.toString()}`;
}

/** The part of the ledger's filters a perimeter's movements answer. */
export type MovementFilters = Partial<
  Pick<TransactionFilters, 'q' | 'categoryId' | 'uncategorized' | 'from' | 'to' | 'direction'>
>;

/** How much history the tab opens on, and the step it grows by when the reader asks. */
export const MOVEMENTS_STEP = MOVEMENTS_PAGE_SIZE;

/**
 * A month as a heading, `2026-05` becoming `Mai 2026`: `formatMonthYear`, capitalised,
 * since French writes months in lower case and this heading stands alone.
 */
export function monthHeading(month: string): string {
  const words = formatMonthYear(new Date(`${month}-01T00:00:00.000Z`));
  return words.charAt(0).toUpperCase() + words.slice(1);
}
