import { z } from 'zod';
import { Decimal } from 'decimal.js';
import { TRANSACTION_TYPES } from './domain.js';

/**
 * Canonical import schema: the shape a batch of transactions has to be in before the API takes
 * it. `POST /v1/import` and `POST /v1/import/reconcile` parse their payload against this and
 * against nothing else, so it is the whole of what an MCP client, a script or anyone else has to
 * target. Turning a raw bank or broker file into it is the caller's work, not this server's:
 * nothing on this side reads a file, and there is no CSV parser and no extractor behind the two
 * routes.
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
 * The same line as a caller writes it, which is not the type above: `currency` carries a
 * default, so it is optional on the way in and always present on the way out. This is the
 * one the two import routes accept, so it is the one `V1ImportDto` declares its array with
 * and the one `docs/api-v1.md` prints -- a body documented from the output type would
 * demand a field the schema fills in.
 */
export type CanonicalTransactionInput = z.input<typeof canonicalTransactionSchema>;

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

/**
 * The fingerprints of a whole batch, in order, with a real repeat kept apart from the
 * duplicate it looks exactly like.
 *
 * `dedupKey` names a line by date, amount and label, and the unique index
 * `(accountId, dedupHash)` turns that into a refusal. A bank statement carrying the same
 * operation twice on the same day is not a mistake, though: two card payments to the same
 * merchant for the same amount is an ordinary thing to happen, and a July BoursoBank
 * statement did exactly that (`CARTE 26/07/26 NUAGEBOX.COM CB*0000`, 12.36 EUR, twice on
 * the 30th, the printed balance proving both are real). Without the rank below, the import
 * keeps one of them and the ledger reads 12.36 EUR above the bank from then on.
 *
 * So the identity of a line is its fingerprint plus its rank among the identical lines of
 * the same batch. Nothing is added to the label: this is somebody's ledger, and a `#2`
 * written into the text of an operation to work around a database constraint is a lie the
 * reader would have to live with forever. The rank lives in the fingerprint, which is an
 * internal name, and it is prefixed rather than appended so that no label can ever be
 * mistaken for one: a bare key always starts with a `YYYY-MM-DD` date, whose fifth
 * character is a `-`, and never a `dupN:`.
 *
 * Three properties this shape has, and they are the reasons it was chosen over letting a
 * caller supply its own `dedupHash`:
 *
 * - The first occurrence keeps the bare key. Every row already written and every
 *   gravestone already laid still answers to the name it was given, so a statement
 *   imported before this existed is still recognised afterwards.
 * - It is stable across re-imports, by construction and not by discipline. The rank
 *   depends on the batch alone and never on what is already stored, so the same statement
 *   always yields the same set of fingerprints; and since the lines being ranked are
 *   indistinguishable, that set does not even depend on the order they arrive in.
 *   Re-importing the July statement produces the same two names and writes nothing.
 * - The protection against a double import is untouched: it is the same set of names on
 *   both passes, so `ON CONFLICT DO NOTHING` still catches every one of them.
 *
 * What it deliberately does not do: rank across batches. Sending the two lines as two
 * separate one-line batches still writes one row, because each batch sees a single
 * occurrence and names it with the bare key. That is the same trade the double-import
 * protection has always made, seen from the other side, and the fix for it is to send the
 * statement as the statement: one batch.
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
