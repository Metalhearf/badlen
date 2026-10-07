import { z } from 'zod';
import { Decimal } from 'decimal.js';
import { TRANSACTION_TYPES } from './domain.js';

/**
 * Canonical import schema: the shape a batch of transactions has to be in before the API
 * takes it, and the whole of what an MCP client or a script has to target. Turning a raw
 * CSV or broker file into it is the caller's work; there is no parser behind the routes.
 *
 * The only module of the package that pulls in zod, and it belongs to the server:
 * importing it from the web app would carry zod into the browser bundle, where it probes
 * for `Function('')` and the app's `script-src 'self'` logs a policy violation on every
 * page load. `sideEffects: false` in the package manifest is what lets the bundler drop
 * it; if the web app ever needs it, call `z.config({ jitless: true })` first.
 */

/** A single normalised transaction line. */
export const canonicalTransactionSchema = z.object({
  /** ISO date (YYYY-MM-DD) of the operation. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Signed decimal string. Negative = money out. */
  amount: z.string().regex(/^-?\d+(\.\d+)?$/),
  currency: z.string().length(3).default('EUR'),
  label: z.string().min(1),
  type: z.enum(TRANSACTION_TYPES).optional(),
  /** Optional category suggestion from whoever extracted the batch. */
  category: z.string().optional(),
  /** Optional counterparty / merchant, when the source distinguishes it from the label. */
  counterparty: z.string().optional(),
  /** Optional transaction fee (brokerage, commission). Non-negative decimal string, money never float. */
  fee: z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .optional(),
  /** Optional tax withheld (CSG/CRDS, withholding tax). Non-negative decimal string. */
  tax: z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .optional(),
});
export type CanonicalTransaction = z.infer<typeof canonicalTransactionSchema>;

/**
 * The same line as a caller writes it: `currency` carries a default, so it is optional on
 * the way in and always present on the way out. `V1ImportDto` and the generated REST API
 * reference use this one, since a body documented from the output type would demand a
 * field the schema fills in.
 */
export type CanonicalTransactionInput = z.input<typeof canonicalTransactionSchema>;

/**
 * Deterministic fingerprint used to detect duplicates across imports: same date, amount
 * and normalised label, same hash.
 *
 * Only imported rows get their `dedupHash` from here. A row entered by hand gets a value
 * unique by construction instead, so two identical operations can both be saved; see
 * `manualDedupKey` in the API's transactions service.
 */
export function dedupKey(tx: Pick<CanonicalTransaction, 'date' | 'amount' | 'label'>): string {
  const normLabel = tx.label.trim().toLowerCase().replace(/\s+/g, ' ');
  // Normalise the amount so "-750.00", "-750", "-750.0" all hash identically
  // (Prisma Decimal.toString() drops trailing zeros, a source that pads to the cent keeps them).
  const normAmount = new Decimal(tx.amount).toString();
  return `${tx.date}|${normAmount}|${normLabel}`;
}

/**
 * The fingerprints of a whole batch, in order, with a real repeat kept apart from the
 * duplicate it looks exactly like.
 *
 * A statement carrying the same operation twice on one day is ordinary: two card payments
 * to the same merchant for the same amount. `dedupKey` names both the same, and the
 * unique index `(accountId, dedupHash)` would then keep one and leave the ledger above
 * the bank for ever. So a line's identity is its fingerprint plus its rank among the
 * identical lines of the same batch.
 *
 * The rank lives in the fingerprint and never in the label: a `#2` written into somebody's
 * ledger to work around a database constraint is a lie they live with. It is prefixed
 * rather than appended so no bare key, which always starts with a date, can be mistaken
 * for one.
 *
 * The first occurrence keeps the bare key, so rows written before this existed still
 * answer to their name. The rank depends on the batch alone and never on what is stored,
 * so re-importing the same statement yields the same names and writes nothing, and
 * `ON CONFLICT DO NOTHING` still catches a double import.
 *
 * It deliberately does not rank across batches: two one-line batches still write one row.
 * The fix is to send the statement as one batch.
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
