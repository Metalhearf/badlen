import { BCP47 } from '@badlen/shared';
import { activeLocale } from './format';

/**
 * A horizon lands on a month, never on a day, so these do not go through `formatDate`,
 * whose day/month/year preference has nothing to say about a date with no day. The year
 * alone is the far end, "dans 30 ans (2056)".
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
