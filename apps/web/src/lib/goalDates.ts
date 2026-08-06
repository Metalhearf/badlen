import { BCP47 } from '@badlen/shared';
import { activeLocale } from './format';

/**
 * A horizon lands on a month, never on a day.
 *
 * "In eight months" is a month, and pretending it is the 6th of that month would be a
 * precision nobody stated. So these two are the only date forms this page uses, and
 * they deliberately do not go through `formatDate`, which formats a day and follows the
 * reader's day/month/year preference: a preference about the order of a day, a month
 * and a year has nothing to say about a date that carries no day.
 *
 * The year alone is the far end, which is the form the owner wrote: "dans 30 ans
 * (2056)". Under two years, the month is what a reader plans around.
 */
export function formatMonthYear(date: Date): string {
  return new Intl.DateTimeFormat(BCP47[activeLocale()], {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function formatYear(date: Date): string {
  return String(date.getUTCFullYear());
}
