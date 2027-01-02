import { Decimal } from 'decimal.js';
import type { RecurringRow } from './dto';
import { ymd } from '../common/date-utc';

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
 * - the gap between one charge and the next has to be the same cycle every time, one of
 *   `CYCLES` months give or take `SLIP_DAYS`, or a week give or take `WEEK_SLIP_DAYS`. Measuring in days rather than bucketing into
 *   calendar months lets a debit slip from the 1st to the previous 31st without losing
 *   its month. A second charge in the same month falls outside every band. One missed
 *   charge does not end the run, two in a row do, unless as many months were skipped a
 *   year earlier, give or take one: that is a pause the commitment keeps every year, like a
 *   tax paid in ten instalments, and the yearly figure counts only the charges it really
 *   makes;
 * - the amounts have to agree, each within `AMOUNT_TOLERANCE_RATIO` of the median or
 *   `AMOUNT_TOLERANCE_FLOOR`, whichever is larger, either over the whole run or on each
 *   side of its price changes. The row states the last amount charged, never a price
 *   nobody paid;
 * - the last charge has to be recent, within two cycles and `STALE_GRACE_DAYS` of the end,
 *   or within the pause it took a year earlier.
 *
 * What it refuses to call recurring, because a card that invents a subscription makes the
 * reader doubt every other figure on the page: a merchant charged more than once in a
 * month off a weekly beat, since keeping one charge per month is how a supermarket comes to
 * look like a subscription; a merchant whose amounts move by more than the tolerance, which
 * knowingly costs the metered bills that swing furthest; and a run shorter than `minRun`,
 * since one interval is a coincidence, unless it is a year long. Even then the pair has to be
 * one year apart, not two with one charge said to be missed, and not paid by card: two meals
 * at one restaurant a year apart are the reader going back, which says nothing of next year.
 *
 * `normalizeRecurringKey` drops the dates, card numbers and transaction-type words that
 * make a bank label vary from month to month. Merging further, on a shared first word say,
 * would fuse two insurance policies. When a key fails as a whole, or keeps a pause that two
 * contracts taking turns would also make, its charges are tried again apart by the numbers
 * their labels repeat, which is all that tells two phone lines or two loans with one
 * creditor apart.
 */

const YEAR_DAYS = 365.25;
const MONTH_DAYS = YEAR_DAYS / 12;
/** A week, in the months every cycle is counted in. */
const WEEK = 7 / MONTH_DAYS;
/** The cadences a charge may keep, in months from one charge to the next. */
const CYCLES = [1, 2, 3, 4, 6, 12, WEEK];
const SLIP_DAYS = 7.5;
const WEEK_SLIP_DAYS = 1;
const STALE_GRACE_DAYS = 15;
const MIN_OCCURRENCES = 3;
/** Two charges a year apart already make a yearly bill; a few weeks of one price do not make a weekly one. */
const minRun = (cycle: number) => (cycle === 12 ? 2 : cycle === WEEK ? 8 : MIN_OCCURRENCES);

/** Paid at a till or online by the reader, rather than drawn by a creditor or sent as a transfer. */
const byCard = (label: string) => /^(CARTE|CB)\b/i.test(label.trim());

/**
 * How far back a cadence is looked for, whatever period the page is showing: room for
 * three charges of the longest cycle, the last of them as old as `STALE_GRACE_DAYS` allows.
 */
export const LOOKBACK_MONTHS = 38;
const AMOUNT_TOLERANCE_RATIO = new Decimal('0.4');
const AMOUNT_TOLERANCE_FLOOR = new Decimal('2');

/** How many rows the card shows at most, biggest monthly cost first. */
const TOP = 20;

const DAY_MS = 86_400_000;

// Leading transaction-type tokens and generic bank noise we strip from labels
// to recover the counterparty / merchant.
const TYPE_TOKENS = new Set([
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

const isNumberish = (token: string) => /\d/.test(token);

/** Split a bank label into tokens, breaking card markers and dates apart. */
function tokenize(label: string): string[] {
  return label
    .replace(/\*/g, ' ')
    .split(/[\s/.,;:_\\|()-]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * Merchant key for recurring detection: uppercase, drop the type words and numbers the
 * label opens with, then anything with a digit (dates, card numbers, amounts) and single
 * letters. Only the opening ones are type words: the « de » of « Salle de sport » stays.
 *
 * `normalizeIncomeSource` in `budget-math.ts` reads the other end of the same labels and
 * borrows it rather than keeping a second copy that would drift.
 */
export function normalizeRecurringKey(label: string): string {
  const tokens = tokenize(label).map((t) => t.toUpperCase());
  let i = 0;
  while (i < tokens.length && (TYPE_TOKENS.has(tokens[i]!) || isNumberish(tokens[i]!))) i++;
  return tokens
    .slice(i)
    .filter((t) => !isNumberish(t) && t.length > 1)
    .join(' ');
}

/** Human readable form of a recurring key, cased as French writes a name: one capital, to open it. */
export function cleanRecurringLabel(key: string): string {
  const lower = key.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** A day and month, or a year: a number every label of the year carries. */
const isDate = (token: string) =>
  /^(19|20)\d\d$/.test(token) || /^(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])$/.test(token);

/**
 * The contract of each charge: the numbers of four digits or more that come back in
 * `MIN_OCCURRENCES` labels, which a due date or an invoice number never does.
 */
function contractOf(charges: RecurringCharge[]): (charge: RecurringCharge) => string {
  const numbers = (c: RecurringCharge) =>
    new Set(tokenize(c.label).filter((t) => /\d{4}/.test(t) && !isDate(t)));
  const seen = new Map<string, number>();
  for (const c of charges) for (const t of numbers(c)) seen.set(t, (seen.get(t) ?? 0) + 1);
  return (c) => [...numbers(c)].filter((t) => seen.get(t)! >= MIN_OCCURRENCES).join(' ');
}

/** A contract as the card names it: its last four digits, so no full line or loan number shows. */
const lastDigits = (ref: string) =>
  ref
    .split(' ')
    .filter(Boolean)
    .map((t) => (t.length > 4 ? `… ${t.slice(-4)}` : t))
    .join(' ');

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

/** Whether every amount of an ascending list lies within the tolerance of their median. */
function agree(sorted: Decimal[]): boolean {
  const middle = median(sorted);
  const tolerance = Decimal.max(middle.mul(AMOUNT_TOLERANCE_RATIO), AMOUNT_TOLERANCE_FLOOR);
  return (
    middle.minus(sorted[0]!).lte(tolerance) &&
    sorted[sorted.length - 1]!.minus(middle).lte(tolerance)
  );
}

/** `agree` on each growing slice the indices make, one amount added at a time, kept sorted. */
function agreeing(amounts: Decimal[], order: number[]): boolean[] {
  const sorted: Decimal[] = [];
  return order.map((i) => {
    const a = amounts[i]!;
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid]!.lte(a)) lo = mid + 1;
      else hi = mid;
    }
    sorted.splice(lo, 0, a);
    return agree(sorted);
  });
}

/**
 * Whether a run's amounts are one price, or several with changes between them. With one
 * change, one side holding `MIN_OCCURRENCES` charges is what tells it from a swing; with
 * more, every price between the first and the last is charged exactly, that many times.
 */
export function priced(amounts: Decimal[]): boolean {
  const n = amounts.length;
  const indices = [...amounts.keys()];
  // head[k]: the first k amounts agree. tail[i]: the amounts from i on agree.
  const head = [false, ...agreeing(amounts, indices)];
  const tail = agreeing(amounts, indices.reverse()).reverse();
  // same[i]: how many amounts from i on equal amounts[i], so exact(i, j) is j - i <= same[i].
  const same: number[] = [];
  for (let i = n - 1; i >= 0; i--) same[i] = amounts[i + 1]?.eq(amounts[i]!) ? same[i + 1]! + 1 : 1;
  // From `i` on: exact prices that each held, then a last one of any length. heldFrom[j]
  // counts the held starts at j or after, so whether one lies in a range is one subtraction.
  const heldFrom = new Array<number>(n + 1).fill(0);
  const anyHeld = (i: number) => {
    const a = i + MIN_OCCURRENCES;
    const b = Math.min(i + same[i]!, n - 1);
    return a <= b && heldFrom[a]! - heldFrom[b + 1]! > 0;
  };
  for (let i = n - 1; i > 0; i--) heldFrom[i] = heldFrom[i + 1]! + (tail[i] || anyHeld(i) ? 1 : 0);
  if (tail[0]) return true;
  for (let k = 1; k < n; k++) {
    if (!head[k]) continue;
    if (tail[k] && (k >= MIN_OCCURRENCES || n - k >= MIN_OCCURRENCES)) return true;
    if (anyHeld(k)) return true;
  }
  return false;
}

/** How many `cycle`s a gap of `days` spans, when it is a whole number of them. */
function spans(days: number, cycle: number): number | undefined {
  const n = Math.round(days / (cycle * MONTH_DAYS));
  const slip = cycle === WEEK ? WEEK_SLIP_DAYS : SLIP_DAYS;
  return n >= 1 && Math.abs(days - n * cycle * MONTH_DAYS) <= slip ? n : undefined;
}

/** The index of the date a year before `date`, give or take `SLIP_DAYS`, or -1. */
function yearBefore(dates: Date[], date: Date): number {
  const at = date.getTime() - YEAR_DAYS * DAY_MS;
  return dates.findIndex((d) => Math.abs(d.getTime() - at) <= SLIP_DAYS * DAY_MS);
}

/**
 * How long the gaps that opened a year before `date` lasted, in days, give or take a month:
 * a pause kept every year may slide, July and August one year, August and September the next.
 */
function gapsAYearBefore(dates: Date[], date: Date): number[] {
  const at = date.getTime() - YEAR_DAYS * DAY_MS;
  const slide = (MONTH_DAYS + SLIP_DAYS) * DAY_MS;
  const gaps: number[] = [];
  for (let k = 1; k < dates.length; k++) {
    if (Math.abs(dates[k - 1]!.getTime() - at) <= slide) {
      gaps.push((dates[k]!.getTime() - dates[k - 1]!.getTime()) / DAY_MS);
    }
  }
  return gaps;
}

/**
 * Whether the gap ending at `dates[i]` was already a gap a year earlier, as long, give or take
 * a month. In the first year of the history, a restart on the day the history opens counts:
 * what came before it is unseen.
 */
function yearly(dates: Date[], i: number): boolean {
  const days = (dates[i]!.getTime() - dates[i - 1]!.getTime()) / DAY_MS;
  if (gapsAYearBefore(dates, dates[i - 1]!).some((g) => Math.abs(g - days) <= SLIP_DAYS)) {
    return true;
  }
  return yearBefore(dates, dates[i - 1]!) < 0 && yearBefore(dates, dates[i]!) === 0;
}

/**
 * The longest tail of `dates` that keeps `cycle`, dates being ascending: the index it starts
 * at, and how many charges a year its yearly pauses skip.
 *
 * A tail rather than the longest run anywhere: what the card claims is a commitment the
 * reader still has, so the run has to reach the last charge. A merchant with a one-off
 * purchase last year and a subscription since the spring keeps the subscription and
 * drops the purchase, because the step between them is five months wide.
 */
function cycleTail(dates: Date[], cycle: number): { start: number; skipped: number } {
  const last = dates[dates.length - 1]!.getTime();
  let start = dates.length - 1;
  let skipped = 0;
  let irregular = false;
  for (let i = dates.length - 1; i > 0; i--) {
    const n = spans((dates[i]!.getTime() - dates[i - 1]!.getTime()) / DAY_MS, cycle);
    if (n === undefined) break;
    if (n > 1) {
      // Back to back, skipped charges are another cycle, or none.
      if (irregular) break;
      const pause = n * cycle < 12 && yearly(dates, i);
      if (!pause && n > 2) break;
      const recent = last - dates[i]!.getTime() < (12 - cycle / 2) * MONTH_DAYS * DAY_MS;
      if (pause && recent) skipped += n - 1;
    }
    irregular = n > 1;
    start = i - 1;
  }
  return { start, skipped };
}

/** Whether `age` days after its last charge, a series is in the pause it took a year earlier. */
function inYearlyPause(dates: Date[], age: number): boolean {
  return gapsAYearBefore(dates, dates[dates.length - 1]!).some((g) => age <= g + STALE_GRACE_DAYS);
}

/** The commitment one merchant's (or one contract's) charges make, if they make one. */
function detectOne(key: string, charges: RecurringCharge[], end: Date): RecurringRow | undefined {
  if (charges.length < 2) return undefined;
  const sorted = [...charges].sort((a, b) => a.date.getTime() - b.date.getTime());
  const dates = sorted.map((c) => c.date);
  const found = CYCLES.map((cycle) => ({ cycle, ...cycleTail(dates, cycle) })).find((t) => {
    const run = sorted.slice(t.start);
    if (run.length < minRun(t.cycle)) return false;
    if (run.length > 2) return true;
    const days = (run[1]!.date.getTime() - run[0]!.date.getTime()) / DAY_MS;
    return spans(days, t.cycle) === 1 && !run.some((c) => byCard(c.label));
  });
  if (!found) return undefined;
  const last = sorted[sorted.length - 1]!;
  const age = (end.getTime() - last.date.getTime()) / DAY_MS;
  const due = 2 * found.cycle * MONTH_DAYS + STALE_GRACE_DAYS;
  if (age > due && !inYearlyPause(dates, age)) return undefined;
  const run = sorted.slice(found.start);
  if (!priced(run.map((c) => c.amount))) return undefined;

  // The price before the last change, said while the change is under a year old and
  // the old price had held, so a bill that wobbles never reads as one.
  let since = run.length - 1;
  while (since > 0 && run[since - 1]!.amount.eq(last.amount)) since--;
  const before = run[since - 1];
  const fresh = end.getTime() - run[since]!.date.getTime() < YEAR_DAYS * DAY_MS;
  const held = before && run[since - 2]?.amount.eq(before.amount);
  return {
    label: cleanRecurringLabel(key),
    amount: last.amount.toFixed(2),
    cycle: found.cycle === WEEK ? 0 : found.cycle,
    perYear: Math.round(12 / found.cycle) - found.skipped,
    ...(held && fresh && { previous: before.amount.toFixed(2), changedOn: ymd(run[since]!.date) }),
    kind: 'expense',
  };
}

/** How many charges a year a cycle makes when it never pauses, 0 being a week. */
const perYearOf = (cycle: number) => (cycle ? 12 / cycle : 52);

function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/**
 * The commitments among `charges`, the dearest over a year first.
 *
 * `charges` are the expense lines of the lookback window, already stripped of internal
 * transfers and of the categories that are not spending. `end` is the last day the
 * lookback covers, and it is what "still running" is measured against. `dismissed` are the
 * labels the reader said were no commitment: they come after the others, outside the cap.
 */
export function detectRecurring(
  charges: RecurringCharge[],
  end: Date,
  dismissed: ReadonlySet<string> = new Set(),
): RecurringRow[] {
  return recurringSeries(charges, end, dismissed).map((s) => s.row);
}

/**
 * `detectRecurring`, each row with the charges it was read from. A contract's row is named
 * after digits its charges' own keys do not carry, so only the detector knows its charges.
 */
export function recurringSeries<C extends RecurringCharge>(
  charges: C[],
  end: Date,
  dismissed: ReadonlySet<string> = new Set(),
): { row: RecurringRow; charges: C[] }[] {
  const found: { row: RecurringRow; charges: C[] }[] = [];
  for (const [key, list] of groupBy(charges, (c) => normalizeRecurringKey(c.label))) {
    if (!key) continue;
    const row = detectOne(key, list, end);
    if (row && row.perYear === perYearOf(row.cycle)) {
      found.push({ row, charges: list });
      continue;
    }
    const contracts = groupBy(list, contractOf(list));
    const parts =
      contracts.size < 2
        ? []
        : [...contracts].flatMap(([ref, part]) => {
            const partRow = detectOne(`${key} ${lastDigits(ref)}`.trim(), part, end);
            return partRow ? [{ row: partRow, charges: part }] : [];
          });
    if (parts.length) found.push(...parts);
    else if (row) found.push({ row, charges: list });
  }

  const yearly = ({ row }: { row: RecurringRow }) => new Decimal(row.amount).mul(row.perYear);
  found.sort((a, b) => yearly(b).comparedTo(yearly(a)));
  return [
    ...found.filter((s) => !dismissed.has(s.row.label)).slice(0, TOP),
    ...found
      .filter((s) => dismissed.has(s.row.label))
      .map((s) => ({ ...s, row: { ...s.row, dismissed: true as const } })),
  ];
}
