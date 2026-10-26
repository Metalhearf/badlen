/**
 * A stored instant read as the calendar day or the calendar month it belongs to.
 *
 * One definition for both ends. The slice is a decision, not a detail of the call site:
 * it says this product reads every date in UTC. Reading a day in the reader's own zone
 * instead is one change here rather than one per call.
 */

/** UTC calendar date as `YYYY-MM-DD`. */
export function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** UTC year-month as `YYYY-MM`. */
export function monthKey(d: Date): string {
  return d.toISOString().slice(0, 7);
}

/** The first of the month `months` after the month `from` falls in. */
export function horizonDate(months: number, from: Date): Date {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}
