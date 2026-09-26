import { isRealDay, openingDateAllowsFuture, openingDateWord } from '@badlen/shared';
import { daysUntil } from './date';

/**
 * What is wrong with this day for this kind of account, as a `wealth` sentence to show, or
 * null when nothing is.
 *
 * The one owner of that question in the browser, because two screens ask it: the
 * opening-date card on an account's Réglages tab, and the property dialog, which writes
 * the same column for a property and for the loan that funds it.
 *
 * The two rules it composes are the route's own, read from the same place it reads them:
 * `isRealDay`, and `openingDateAllowsFuture` for the kinds of date that have no tomorrow.
 * A loan's first instalment does have one, so only the calendar question is asked of it.
 *
 * The sentence takes the field's own word as `date`, from `openingDateWord` like the label
 * above the box, so no answer can name a field the heading does not.
 *
 * The future is measured against the READER's calendar (`daysUntil`) and not the UTC day,
 * which is stricter than the route's tolerance: the two doors can then only disagree about
 * a day the reader's own calendar calls tomorrow.
 */
export function openingDateProblem(type: string, day: string): string | null {
  if (!isRealDay(day)) return 'accounts.settings.openedAtNotADay';
  if (!openingDateAllowsFuture(type) && (daysUntil(day) ?? 0) > 0) {
    return `accounts.settings.dates.${openingDateWord(type)}.future`;
  }
  return null;
}
