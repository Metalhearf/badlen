import { z } from 'zod';
import { Decimal } from 'decimal.js';
import { isRealDay, isStatableDay, TRANSACTION_TYPES } from './domain.js';
import { fitsMoneyColumn } from './money.js';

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

/**
 * Why a line was refused, as a key rather than a sentence.
 *
 * The schema lives in a package that knows nothing of a request's language, and a batch
 * is refused to a caller who has to tell their own reader WHICH line is wrong and WHY —
 * "wrong format" about forty lines is a dead end for them. So each check names its own
 * failure here, and `apps/api` turns the key into a sentence in the reader's language.
 * A key nothing recognises still carries zod's own English message, which beats silence.
 */
export const CANONICAL_ISSUE_KEYS = [
  'date.format',
  'date.notADay',
  'date.outOfReach',
  'amount.format',
  'amount.tooLarge',
  'label.empty',
  'currency.format',
  'fee.format',
  'tax.format',
  'type.unknown',
] as const;
export type CanonicalIssueKey = (typeof CANONICAL_ISSUE_KEYS)[number];

const DECIMAL_STRING = /^-?\d+(\.\d+)?$/;
const POSITIVE_DECIMAL_STRING = /^\d+(\.\d+)?$/;
const ISO_DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Does this figure fit a money column — asked only of a string already shaped like a
 * number. zod runs every check of a field and keeps every failure, so a refinement
 * placed after a pattern still sees the values that pattern turned down, and
 * `new Decimal('abc')` throws rather than answering false. Passing the shape back means
 * a malformed figure is refused once, by name, instead of twice or by an exception.
 */
const inRange =
  (shape: RegExp) =>
  (value: string): boolean =>
    !shape.test(value) || fitsMoneyColumn(value);

/**
 * The two halves of the day rule, each asked only of what the half before it let through,
 * for the reason `inRange` gives: zod runs every check of a field and keeps every
 * failure, so a batch with one malformed date would otherwise be refused three times over
 * and the caller would read three sentences about one line.
 */
const dayExists = (day: string): boolean => !ISO_DAY_SHAPE.test(day) || isRealDay(day);
const dayInReach = (day: string): boolean => !isRealDay(day) || isStatableDay(day);

/**
 * A single normalised transaction line.
 *
 * There is no `category` here, and its absence is the decision. The field used to be
 * taken, counted by the dry run, and written nowhere: `commit` never carried it to the
 * row, so a caller that filed ten operations by category was told it had and the ledger
 * showed ten uncategorized lines. An extractor's guess at a category is also the work the
 * app's own rules already do, from the reader's own patterns, over every operation however
 * it arrived. Two paths at that job are worth less than one good one, so a line carries
 * what only the extractor knows — day, amount, label, fee, tax — and filing stays where it
 * is.
 */
export const canonicalTransactionSchema = z.object({
  /**
   * ISO date (YYYY-MM-DD) of the operation, and a day the calendar has.
   *
   * The shape used to be the whole of it, which cost two defects at once. A month past
   * twelve went through every check here and died inside Prisma, where an invalid Date
   * is a 500 telling the caller to try again — the one piece of advice that can never
   * work. And a 31 February went through too, where `new Date` rolls it forward to the
   * 3rd of March in silence, so a statement whose 28 was mis-read as 31 changes month
   * without a word. `isStatableDay` is both halves: the day exists, and it is one a
   * reader could be stating.
   */
  date: z
    .string()
    .regex(ISO_DAY_SHAPE, 'date.format')
    .refine(dayExists, 'date.notADay')
    .refine(dayInReach, 'date.outOfReach'),
  /**
   * Signed decimal string. Negative = money out.
   *
   * Bounded by what the column holds, which is the check `AddBalanceDto` has always had
   * and this schema had not: the same outsized figure was a clean 400 through one door
   * and a numeric overflow — a 500 — through the other. The number of decimals is
   * deliberately NOT bounded here: a source that pads to four decimals is ordinary, the
   * column keeps two, and the dry run's totals are summed with Decimal for that reason.
   */
  amount: z
    .string()
    .regex(DECIMAL_STRING, 'amount.format')
    .refine(inRange(DECIMAL_STRING), 'amount.tooLarge'),
  currency: z.string().length(3, 'currency.format').default('EUR'),
  label: z.string().min(1, 'label.empty'),
  type: z.enum(TRANSACTION_TYPES, { error: () => 'type.unknown' }).optional(),
  /** Optional counterparty / merchant, when the source distinguishes it from the label. */
  counterparty: z.string().optional(),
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
