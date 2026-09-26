import { monthsBefore } from '@badlen/shared';

// The calendar day and the calendar month of a stored instant are the same question on
// both ends of the product, so they are answered once in `@badlen/shared` and re-exported
// here: the API reads its UTC date helpers from this one file.
export { ymd, monthKey } from '@badlen/shared';

// UTC date functions, factored out from budget/accounts/snapshots.
// Same semantics as the original implementations (UTC midnight, day bounds, etc.).

/** Today, aligned to UTC midnight. */
export function utcToday(): Date {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Start of the UTC day (00:00:00.000). */
export function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
}

/** End of the UTC day (23:59:59.999). */
export function endOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

/** First day of the UTC month (00:00:00.000). */
export function firstOfMonthUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0));
}

/** Last day of the UTC month (23:59:59.999). */
export function lastOfMonthUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 23, 59, 59, 999));
}

/** Goes forward `n` months keeping the UTC time, with the day clamped. */
export function addMonths(d: Date, n: number): Date {
  return monthsBefore(d, -n);
}

/**
 * Goes back `n` months keeping the UTC time, with the day of the month clamped to the
 * length of the target month: a month before 31 January is 28 February, not 3 March.
 *
 * The rule, and the fifteen lines defending it, live in `monthsBefore`
 * (packages/shared/src/perf.ts). These two are UTC-named aliases so the budget module
 * reads like the rest of this file; they are not a second answer to the question.
 */
export function subMonths(d: Date, n: number): Date {
  return monthsBefore(d, n);
}
