import { z } from 'zod';
import { Decimal } from 'decimal.js';
import { TRANSACTION_TYPES } from './domain.js';

/**
 * Canonical import schema: the versioned internal contract every raw bank/broker file
 * (CSV, PDF, Excel) is normalised into, whether by a deterministic parser or the AI adapter.
 * Documented here so others can target it directly or contribute mapping profiles.
 */

export const CANONICAL_SCHEMA_VERSION = 1;

/** A single normalised transaction line. */
export const canonicalTransactionSchema = z.object({
  /** ISO date (YYYY-MM-DD) of the operation. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Signed decimal string. Negative = money out. */
  amount: z.string().regex(/^-?\d+(\.\d+)?$/),
  currency: z.string().length(3).default('EUR'),
  label: z.string().min(1),
  type: z.enum(TRANSACTION_TYPES).optional(),
  /** Optional category suggestion (from a parser rule or the AI). */
  category: z.string().optional(),
  /** Optional counterparty / merchant, when the source distinguishes it from the label. */
  counterparty: z.string().optional(),
  /** Optional transaction fee (brokerage, commission). Non-negative decimal string, money never float. */
  fee: z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .optional(),
  /** Optional tax withheld (CSG/CRDS, impôt prélevé à la source). Non-negative decimal string. */
  tax: z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .optional(),
});
export type CanonicalTransaction = z.infer<typeof canonicalTransactionSchema>;

/** A parsed file ready for the preview/staging step. */
export const canonicalImportSchema = z.object({
  schemaVersion: z.literal(CANONICAL_SCHEMA_VERSION),
  /** Identifier of the mapping profile / parser that produced this, for traceability. */
  source: z.string(),
  /** Suggested target account (institution or account name), resolved during preview. */
  suggestedAccount: z.string().optional(),
  transactions: z.array(canonicalTransactionSchema),
});
export type CanonicalImport = z.infer<typeof canonicalImportSchema>;

/**
 * Deterministic fingerprint used to detect duplicates across imports.
 * Same date + amount + normalised label => same hash.
 */
export function dedupKey(tx: Pick<CanonicalTransaction, 'date' | 'amount' | 'label'>): string {
  const normLabel = tx.label.trim().toLowerCase().replace(/\s+/g, ' ');
  // Normalise the amount so "-750.00", "-750", "-750.0" all hash identically
  // (Prisma Decimal.toString() drops trailing zeros, CSV input keeps them).
  const normAmount = new Decimal(tx.amount).toString();
  return `${tx.date}|${normAmount}|${normLabel}`;
}
