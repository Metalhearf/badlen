import { z } from 'zod';
import { Decimal } from 'decimal.js';
import { TRANSACTION_TYPES } from './domain.js';

/**
 * Canonical import schema: the shape a batch of transactions has to be in before the API takes
 * it. `POST /v1/import` and `POST /v1/import/reconcile` parse their payload against this and
 * against nothing else, so it is the whole of what an MCP client, a script or anyone else has to
 * target. Turning a raw bank or broker file into it is the caller's work, not this server's: the
 * deterministic CSV parser and the AI adapter that used to feed this schema went on 31 July 2026
 * with the routes that were their only callers, and nothing here reads a file any more.
 *
 * This is the only module of the package that pulls in zod, and it belongs to the
 * server: importing it from the web app would carry zod into the browser bundle, where
 * it probes for `Function('')` to decide whether to compile its validators, which the
 * app's `script-src 'self'` refuses. Zod falls back on its own, so nothing breaks, but
 * the browser logs a policy violation on every page load. `sideEffects: false` in the
 * package manifest is what lets the bundler drop this module while the web app has no
 * use for it; if one ever does, call `z.config({ jitless: true })` before the first
 * schema is built.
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
 * Deterministic fingerprint used to detect duplicates across imports.
 * Same date + amount + normalised label => same hash.
 *
 * Only rows that come from an import get their `dedupHash` from here. A row entered by
 * hand gets a value unique by construction instead, so that two identical operations can
 * both be saved; see `manualDedupKey` in the API's transactions service for why, and for
 * what it costs.
 */
export function dedupKey(tx: Pick<CanonicalTransaction, 'date' | 'amount' | 'label'>): string {
  const normLabel = tx.label.trim().toLowerCase().replace(/\s+/g, ' ');
  // Normalise the amount so "-750.00", "-750", "-750.0" all hash identically
  // (Prisma Decimal.toString() drops trailing zeros, a source that pads to the cent keeps them).
  const normAmount = new Decimal(tx.amount).toString();
  return `${tx.date}|${normAmount}|${normLabel}`;
}
