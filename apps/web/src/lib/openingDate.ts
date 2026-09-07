import { isRealDay, openingDateAllowsFuture, openingDateWord } from '@badlen/shared';
import { daysUntil } from './date';

/**
 * What is wrong with this day for this kind of account, as a `wealth` sentence to show,
 * or null when nothing is.
 *
 * The one owner of that question in the browser, because more than one screen asks it:
 * the opening-date card on an account's Réglages tab, and the property dialog, which
 * writes the same column for a property and for the loan that funds it. Written twice,
 * the two screens refused different things -- the dialog refused nothing at all, so a
 * mistyped year reached the route over writes that had already landed, and `29/02` was
 * stored as the first of March by both.
 *
 * The two rules it composes are the route's own, read from the same place it reads them:
 * `isRealDay`, and `openingDateAllowsFuture` for the kinds of date that have no tomorrow.
 * A loan's first instalment does have one -- a mortgage signed today whose first payment
 * falls next month is the ordinary way one starts -- so only the calendar question is
 * asked of it.
 *
 * The sentence it names takes the field's own word as `date`, so a screen with two date
 * boxes says which of them it is talking about. Every caller passes it, drawn from
 * `openingDateWord` like the label above the box, so no answer can name a field the
 * heading does not.
 *
 * The future is measured against the READER's calendar (`daysUntil`) and not the UTC day,
 * which is stricter than the route's one-day tolerance. Deliberately so: the two doors can
 * then only disagree about a day the reader's own calendar calls tomorrow, which they were
 * never going to be told is today.
 */
export function openingDateProblem(type: string, day: string): string | null {
  if (!isRealDay(day)) return 'accounts.settings.openedAtNotADay';
  if (!openingDateAllowsFuture(type) && (daysUntil(day) ?? 0) > 0) {
    return `accounts.settings.dates.${openingDateWord(type)}.future`;
  }
  return null;
}
