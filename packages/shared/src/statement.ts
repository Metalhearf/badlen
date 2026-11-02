/**
 * A bank statement file read by the API (`apps/api/src/import/statement-reader.ts`), and how
 * the columns of a CSV map onto an operation. The template is remembered per account, since
 * one bank writes the same columns every month.
 */
export const STATEMENT_FORMATS = ['csv', 'ofx', 'qif'] as const;
export type StatementFormat = (typeof STATEMENT_FORMATS)[number];

export const STATEMENT_DELIMITERS = [';', ',', '\t', '|'] as const;
export const STATEMENT_DATE_ORDERS = ['dmy', 'mdy', 'ymd'] as const;
export const STATEMENT_DECIMALS = [',', '.'] as const;

export interface StatementTemplate {
  delimiter: (typeof STATEMENT_DELIMITERS)[number];
  /** The first row of the table names the columns rather than carrying an operation. */
  header: boolean;
  /** Zero-based column indexes. `amount` is a signed column; `debit` and `credit` replace it. */
  date: number;
  label: number;
  amount: number | null;
  debit: number | null;
  credit: number | null;
  /** What the bank charged on top of the amount, subtracted from it. */
  fee?: number | null;
  /** A row this column marks as reverted, declined or pending moved no money and is skipped. */
  state?: number | null;
  dateOrder: (typeof STATEMENT_DATE_ORDERS)[number];
  decimal: (typeof STATEMENT_DECIMALS)[number];
}

/** The largest file the reader takes; a year of a busy current account is a few hundred kB. */
export const STATEMENT_MAX_BYTES = 5 * 1024 * 1024;
