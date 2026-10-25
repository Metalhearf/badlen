import { isRealDay, openingDateAllowsFuture, openingDateWord } from '@badlen/shared';
import { daysUntil } from './date';

/**
 * What is wrong with this day for this kind of account, as a `wealth` sentence, or null.
 * Shared by the opening-date card and the property dialog, with the route's own rules
 * (`isRealDay`, `openingDateAllowsFuture`) and the field's own word (`openingDateWord`).
 * The future is the READER's calendar (`daysUntil`), stricter than the route's UTC
 * tolerance.
 */
export function openingDateProblem(type: string, day: string): string | null {
  if (!isRealDay(day)) return 'accounts.settings.openedAtNotADay';
  if (!openingDateAllowsFuture(type) && (daysUntil(day) ?? 0) > 0) {
    return `accounts.settings.dates.${openingDateWord(type)}.future`;
  }
  return null;
}
