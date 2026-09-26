/**
 * A stored instant read as the calendar day or the calendar month it belongs to.
 *
 * One definition for both ends, because the two were being written out at the call site:
 * `toISOString().slice(0, 10)` stood in thirty-two places of the API alone, next to a
 * helper that already said the same thing, and one of them shadowed that helper with a
 * local of the same name. A slice is not a decision anybody should take again: what it
 * really says is that this product reads a date in UTC, everywhere, and the day a value
 * had to be read in the reader's own zone instead, a slice would have had to be found
 * thirty-two times.
 */

/** UTC calendar date as `YYYY-MM-DD`. */
export function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** UTC year-month as `YYYY-MM`. */
export function monthKey(d: Date): string {
  return d.toISOString().slice(0, 7);
}
