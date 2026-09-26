import { Decimal } from 'decimal.js';
import type { RecurringRow } from './dto';

/**
 * What makes a charge recurring, and what does not.
 *
 * "Seen in three different calendar months of the displayed period" answers wrong twice
 * over: it never fires on the one-month window the page opens on, which straddles at most
 * two calendar months, and where it does fire it names the merchants visited weekly
 * rather than the monthly debits, because frequency alone decides both membership and
 * rank.
 *
 * So recurrence is asked of the history rather than of the chart's window, and of the
 * shape of the series rather than of its size:
 *
 * - the merchant's charges are looked for over the last `LOOKBACK_MONTHS` months,
 *   whatever period the reader is looking at, because a cadence needs more months than a
 *   chart window is obliged to hold;
 * - the gap between one charge and the next has to be a month every time, within
 *   `[CYCLE_MIN_DAYS, CYCLE_MAX_DAYS]`. Measuring in days rather than bucketing into
 *   calendar months lets a debit slip from the 1st to the previous 31st without losing
 *   its month, and it is one test instead of three: a quarterly bill, a skipped month and
 *   a second charge in the same month all fall outside the band;
 * - the amounts have to agree, each within `AMOUNT_TOLERANCE_RATIO` of the run's median
 *   or `AMOUNT_TOLERANCE_FLOOR`, whichever is larger. The floor is what lets a
 *   subscription go from 9,99 to 10,99 and stay one subscription;
 * - the last charge has to be recent, within `STALE_AFTER_DAYS` of the end.
 *
 * What it refuses to call recurring, because a card that invents a subscription makes the
 * reader doubt every other figure on the page: anything that does not come back every
 * month, since a quarterly bill and an annual tax are regular without being monthly
 * commitments; a merchant charged more than once in a month, since keeping one charge per
 * month is how a supermarket comes to look like a subscription; a merchant whose amounts
 * move by more than the tolerance, which knowingly costs the metered bills that really do
 * swing; and fewer than `MIN_OCCURRENCES` charges, since one interval is a coincidence.
 *
 * `normalizeRecurringKey` drops the dates, card numbers and transaction-type words that
 * make a bank label vary from month to month, and the key is left at that. Merging
 * further, on a shared first word say, would fuse two insurance policies and their
 * amounts would then break the agreement of a real monthly one.
 */

/** How far back a cadence is looked for, whatever period the page is showing. */
export const LOOKBACK_MONTHS = 12;

const MIN_OCCURRENCES = 3;
const CYCLE_MIN_DAYS = 23;
const CYCLE_MAX_DAYS = 38;
const STALE_AFTER_DAYS = 45;
const AMOUNT_TOLERANCE_RATIO = new Decimal('0.25');
const AMOUNT_TOLERANCE_FLOOR = new Decimal('2');

/** How many rows the card shows at most, biggest monthly amount first. */
const TOP = 20;

const DAY_MS = 86_400_000;

// Leading transaction-type tokens and generic bank noise we strip from labels
// to recover the counterparty / merchant.
export const TYPE_TOKENS = new Set([
  'VIR',
  'VIREMENT',
  'SEPA',
  'INST',
  'INSTANTANE',
  'INSTANTANEE',
  'PRLV',
  'PRELEVEMENT',
  'PRELVT',
  'CARTE',
  'CB',
  'RETRAIT',
  'RET',
  'DAB',
  'PAIEMENT',
  'PAIMT',
  'ACHAT',
  'CHEQUE',
  'CHQ',
  'COTISATION',
  'COMMISSION',
  'FRAIS',
  'RECU',
  'EMIS',
  'DE',
  'RECEIVED',
]);

export function isNumberish(token: string): boolean {
  return /\d/.test(token);
}

/**
 * Split a bank label into normalized tokens, breaking card markers and dates apart.
 *
 * Written for the merchant key below; `normalizeIncomeSource` in `budget.service.ts`
 * reads the other end of the same labels and borrows it rather than keeping a second
 * copy that would drift.
 */
export function tokenize(label: string): string[] {
  return label
    .replace(/\*/g, ' ')
    .split(/[\s/.,;:_\\|()-]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

export function titleCase(s: string): string {
  return s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Merchant key for recurring detection: uppercase, drop anything with a digit
 * (dates, card numbers, amounts), drop type prefixes and single letters, collapse.
 */
export function normalizeRecurringKey(label: string): string {
  return tokenize(label)
    .map((t) => t.toUpperCase())
    .filter((t) => !isNumberish(t))
    .filter((t) => !TYPE_TOKENS.has(t))
    .filter((t) => t.length > 1)
    .join(' ')
    .trim();
}

/** Human readable form of a recurring key. */
export function cleanRecurringLabel(key: string): string {
  return titleCase(key);
}

/** One outflow, as the detector needs to read it: when it left, and how much. */
export interface RecurringCharge {
  date: Date;
  /** Positive: what left the account. */
  amount: Decimal;
  label: string;
}

/** The middle value, averaging the two middle ones on an even count. */
function median(sorted: Decimal[]): Decimal {
  const mid = sorted.length >> 1;
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return sorted[mid - 1]!.plus(sorted[mid]!).div(2);
}

/**
 * The longest tail of `dates` whose every step is a month, dates being ascending.
 *
 * A tail rather than the longest run anywhere: what the card claims is a commitment the
 * reader still has, so the run has to reach the last charge. A merchant with a one-off
 * purchase last year and a subscription since the spring keeps the subscription and
 * drops the purchase, because the step between them is five months wide.
 */
function monthlyTailLength(dates: Date[]): number {
  let length = 1;
  for (let i = dates.length - 1; i > 0; i--) {
    const gap = (dates[i]!.getTime() - dates[i - 1]!.getTime()) / DAY_MS;
    if (gap < CYCLE_MIN_DAYS || gap > CYCLE_MAX_DAYS) break;
    length += 1;
  }
  return length;
}

/**
 * The monthly commitments among `charges`, biggest first.
 *
 * `charges` are the expense lines of the lookback window, already stripped of internal
 * transfers and of the categories that are not spending. `end` is the last day the
 * lookback covers, and it is what "still running" is measured against.
 */
export function detectRecurring(charges: RecurringCharge[], end: Date): RecurringRow[] {
  const byMerchant = new Map<string, RecurringCharge[]>();
  for (const charge of charges) {
    const key = normalizeRecurringKey(charge.label);
    if (!key) continue;
    const list = byMerchant.get(key);
    if (list) list.push(charge);
    else byMerchant.set(key, [charge]);
  }

  const rows: RecurringRow[] = [];
  for (const [key, list] of byMerchant) {
    if (list.length < MIN_OCCURRENCES) continue;
    const sorted = [...list].sort((a, b) => a.date.getTime() - b.date.getTime());

    const last = sorted[sorted.length - 1]!;
    if ((end.getTime() - last.date.getTime()) / DAY_MS > STALE_AFTER_DAYS) continue;

    const length = monthlyTailLength(sorted.map((c) => c.date));
    if (length < MIN_OCCURRENCES) continue;
    const run = sorted.slice(sorted.length - length);

    const amounts = run.map((c) => c.amount).sort((a, b) => a.comparedTo(b));
    const middle = median(amounts);
    const tolerance = Decimal.max(middle.mul(AMOUNT_TOLERANCE_RATIO), AMOUNT_TOLERANCE_FLOOR);
    if (amounts.some((a) => a.minus(middle).abs().gt(tolerance))) continue;

    rows.push({
      label: cleanRecurringLabel(key),
      amount: middle.toFixed(2),
      months: run.length,
      kind: 'expense',
    });
  }

  return rows.sort((a, b) => new Decimal(b.amount).comparedTo(new Decimal(a.amount))).slice(0, TOP);
}
