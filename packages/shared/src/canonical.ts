import { z } from 'zod';
import { Decimal } from 'decimal.js';
import {
  isRealDay,
  isStatableDay,
  TRANSACTION_LABEL_MAX_LENGTH,
  TRANSACTION_TYPES,
} from './domain.js';
import { fitsMoneyColumn } from './money.js';

/**
 * Canonical import schema: the shape a batch of transactions must have before the API
 * takes it, and all an MCP client or script targets. The statement screen's OFX, QIF and
 * CSV files are turned into it by `apps/api/src/import/statement-reader.ts`.
 *
 * Server-only: imported by the web app, zod probes `Function('')` and trips the CSP on
 * every page load. If the web ever needs it, call `z.config({ jitless: true })` first.
 */

/**
 * Why a line was refused, as a key: the caller must tell their reader WHICH line is wrong
 * and WHY, and `apps/api` turns the key into a sentence in the reader's language. An
 * unknown key still carries zod's English message.
 */
export const CANONICAL_ISSUE_KEYS = [
  'date.format',
  'date.notADay',
  'date.outOfReach',
  'amount.format',
  'amount.tooLarge',
  'label.empty',
  'label.tooLong',
  'counterparty.tooLong',
  'currency.format',
  'currency.notConverted',
  'fee.format',
  'tax.format',
  'type.unknown',
] as const;
export type CanonicalIssueKey = (typeof CANONICAL_ISSUE_KEYS)[number];

const DECIMAL_STRING = /^-?\d+(\.\d+)?$/;
const POSITIVE_DECIMAL_STRING = /^\d+(\.\d+)?$/;
const ISO_DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Does this figure fit a money column, asked only of a string already shaped like a number:
 * zod runs every check and keeps every failure, and `new Decimal('abc')` throws.
 */
const inRange =
  (shape: RegExp) =>
  (value: string): boolean =>
    !shape.test(value) || fitsMoneyColumn(value);

/**
 * The two halves of the day rule, each asked only of what the one before let through, so
 * one malformed date is refused once, not three times.
 */
const dayExists = (day: string): boolean => !ISO_DAY_SHAPE.test(day) || isRealDay(day);
const dayInReach = (day: string): boolean => !isRealDay(day) || isStatableDay(day);

/**
 * A single normalised transaction line. No `category`: it was once taken and never
 * written, and filing is the app's own rules' work.
 */
export const canonicalTransactionSchema = z.object({
  /**
   * ISO date (YYYY-MM-DD) of the operation, and a day the calendar has: a month past twelve
   * died in Prisma as a 500, and a 31 February rolled to 3 March in silence.
   */
  date: z
    .string()
    .regex(ISO_DAY_SHAPE, 'date.format')
    .refine(dayExists, 'date.notADay')
    .refine(dayInReach, 'date.outOfReach'),
  /**
   * Signed decimal string. Negative = money out. Bounded by the column, as `AddBalanceDto`
   * is; decimals deliberately NOT bounded (a source padding to four is ordinary, and the
   * dry run sums with Decimal).
   */
  amount: z
    .string()
    .regex(DECIMAL_STRING, 'amount.format')
    .refine(inRange(DECIMAL_STRING), 'amount.tooLarge'),
  /** Nothing converts money (`valuation-currency.ts` in apps/api): another would be summed as euros. */
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'currency.format')
    .refine((c): boolean => c === 'EUR', 'currency.notConverted')
    .default('EUR'),
  label: z.string().min(1, 'label.empty').max(TRANSACTION_LABEL_MAX_LENGTH, 'label.tooLong'),
  type: z.enum(TRANSACTION_TYPES, { error: () => 'type.unknown' }).optional(),
  /** Optional counterparty / merchant, when the source distinguishes it from the label. */
  counterparty: z.string().max(TRANSACTION_LABEL_MAX_LENGTH, 'counterparty.tooLong').optional(),
  /** Optional transaction fee (brokerage, commission). Non-negative decimal string, money never float. */
  fee: z
    .string()
    .regex(POSITIVE_DECIMAL_STRING, 'fee.format')
    .refine(inRange(POSITIVE_DECIMAL_STRING), 'amount.tooLarge')
    .optional(),
  /** Optional tax withheld (CSG/CRDS, withholding tax). Non-negative decimal string. */
  tax: z
    .string()
    .regex(POSITIVE_DECIMAL_STRING, 'tax.format')
    .refine(inRange(POSITIVE_DECIMAL_STRING), 'amount.tooLarge')
    .optional(),
});
export type CanonicalTransaction = z.infer<typeof canonicalTransactionSchema>;

/**
 * The same line as a caller writes it, `currency` optional: `V1ImportDto` and the REST
 * reference document the input, not the output type.
 */
export type CanonicalTransactionInput = z.input<typeof canonicalTransactionSchema>;

/**
 * Deterministic fingerprint used to detect duplicates across imports: same date, amount
 * and normalised label, same hash. Imported rows only; see `manualDedupKey` in the API.
 */
export function dedupKey(tx: Pick<CanonicalTransaction, 'date' | 'amount' | 'label'>): string {
  const normLabel = tx.label.trim().toLowerCase().replace(/\s+/g, ' ');
  // "-750.00", "-750" and "-750.0" hash alike: Prisma's Decimal drops trailing zeros.
  const normAmount = new Decimal(tx.amount).toString();
  return `${tx.date}|${normAmount}|${normLabel}`;
}

/**
 * The fingerprints of a whole batch, a real repeat kept apart from the duplicate it looks
 * exactly like: two identical card payments on one day are ordinary, and the unique index
 * would keep only one.
 *
 * The rank lives in a `dupN:` prefix, never in the label, and the first occurrence keeps
 * the bare key. It depends on the batch alone, so re-importing writes nothing. Not across
 * batches: send the statement as one batch.
 */
export function batchDedupKeys(
  txs: Pick<CanonicalTransaction, 'date' | 'amount' | 'label'>[],
): string[] {
  const occurrences = new Map<string, number>();
  return txs.map((tx) => {
    const base = dedupKey(tx);
    const rank = (occurrences.get(base) ?? 0) + 1;
    occurrences.set(base, rank);
    return rank === 1 ? base : `dup${rank}:${base}`;
  });
}
