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
