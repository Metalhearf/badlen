// Date helpers for text date inputs shown in EU/FR order (DD/MM/YYYY), stored as
// ISO (YYYY-MM-DD). Native <input type="date"> follows the browser locale (often
// MM/DD), which we want to avoid.

export const isoToFr = (iso?: string | null): string => {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : '';
};

export const frToIso = (fr: string): string | undefined => {
  const m = fr.trim().match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (!m) return undefined;
  const iso = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? undefined : iso;
};

/**
 * Whole days between a stored `YYYY-MM-DD` day and today, never negative.
 *
 * Both ends are taken as UTC calendar days, which is how every date in this
 * application is stored: a price day parsed in local time lands an hour off and
 * turns a same-day figure into a one-day-old one for anybody east of Greenwich.
 * A day in the future reads as 0 rather than as a negative age.
 */
export function ageDays(day: string, now: Date = new Date()): number {
  const then = new Date(`${day}T00:00:00Z`).getTime();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.max(0, Math.round((today - then) / 86_400_000));
}

/** The unit an age is worth saying in, coarsening as it grows. */
export type AgeUnit = 'today' | 'day' | 'month' | 'year';

/**
 * An age in days, told in the largest unit that still says something true.
 *
 * "il y a 1 247 jours" is a fact nobody can read; "il y a 3 ans" is the same fact
 * at the precision the question deserves, because the question a stated value
 * raises is whether it is from this season or from another life. The unit changes
 * at a month and at a year, and both boundaries round down: 45 days is one month
 * and never two, so the age can only ever understate itself and never claim a
 * value is older than it is.
 */
export function ageIn(days: number): { unit: AgeUnit; count: number } {
  if (days === 0) return { unit: 'today', count: 0 };
  if (days < 31) return { unit: 'day', count: days };
  if (days >= 365) return { unit: 'year', count: Math.floor(days / 365) };
  // The average month rather than 30 days, so a year's worth of months stops at
  // eleven and the reader never sees "il y a 12 mois" the day before "il y a 1 an".
  return { unit: 'month', count: Math.max(1, Math.floor(days / 30.44)) };
}

/**
 * Calendar days from the reader's today to a stored `YYYY-MM-DD` day, negative once
 * that day is behind them, and null when the string is not a day.
 *
 * Two decisions, and both are what keeps the figure honest.
 *
 * Calendar days, never elapsed time. A deadline is a day, not an instant: subtracting
 * two timestamps and dividing by 86 400 000 answers "in 0 days" to a reader at 23:00
 * whose deadline is tomorrow morning, because one hour is less than a day. So both
 * ends are reduced to a calendar day first and subtracted only after. Reducing them
 * through `Date.UTC` on the triple, rather than through the local midnights, also
 * makes the division exact across a daylight-saving change, where one of those local
 * days is 23 or 25 hours long.
 *
 * The reader's own days, not UTC's, which is where this parts company with `ageDays`
 * above: `getDate()` and not `getUTCDate()`. How old a quote is belongs to the quote,
 * and is read in the calendar the data is stored in; how long a reader has left
 * belongs to the reader, and somebody in Auckland whose own calendar already says the
 * 1st must not be told the 1st is still tomorrow. The day itself is split rather than
 * parsed, since `new Date('2027-08-01')` is midnight UTC and is already 31/07 for
 * every reader west of Greenwich.
 */
export function daysUntil(day: string, now: Date = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!m) return null;
  const target = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86_400_000);
}

/** The form a delay is worth saying in, on either side of today. */
export type DelayUnit =
  'today' | 'tomorrow' | 'days' | 'years' | 'yesterday' | 'daysAgo' | 'yearsAgo';

/**
 * A delay in days, told in the form that still says something to a reader.
 *
 * A day count is the point of the figure: the owner asked for "dans 487 jours" in as
 * many words, and at a year and a half that is what a horizon is worth saying in.
 * `ageIn` above coarsens at a month instead, for a question of its own (a stated price
 * is either from this season or from another life), but its complaint holds at the far
 * end of this scale too: "il y a 1 247 jours" is a fact nobody can read. Three digits
 * is exactly as far as a day count goes without needing a thousands separator to be
 * read at all, so 999 days is the last one, and past it the figure becomes the years a
 * reader actually plans in: an assurance-vie opened this month matures in 2 922 days.
 *
 * Those years are floored and said as "plus de", never rounded to the nearest. A
 * countdown that rounds up tells a reader they have longer to wait than they do, on a
 * card whose whole point is that withdrawing early costs them something.
 *
 * Today and tomorrow are named rather than counted, so no reader is ever shown "dans
 * 0 jour", and yesterday with them: a day that has just passed is the one case where a
 * negative count would read as an error rather than as a fact.
 */
export function delayIn(days: number): { unit: DelayUnit; count: number } {
  if (days === 0) return { unit: 'today', count: 0 };
  if (days === 1) return { unit: 'tomorrow', count: 1 };
  if (days === -1) return { unit: 'yesterday', count: 1 };
  if (days > 999) return { unit: 'years', count: Math.floor(days / 365.25) };
  if (days < -999) return { unit: 'yearsAgo', count: Math.floor(-days / 365.25) };
  return days > 0 ? { unit: 'days', count: days } : { unit: 'daysAgo', count: -days };
}
