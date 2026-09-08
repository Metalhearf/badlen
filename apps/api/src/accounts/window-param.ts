import { BadRequestException } from '@nestjs/common';
import { TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
import { msgWith } from '../common/errors';

/**
 * The time window a request asked for: this route's default when it named none, the
 * named one when the application really serves it, and a refusal otherwise.
 *
 * The three routes that take `?window=` read it here rather than each one for itself,
 * because they used to read it three times and one of the three had stopped agreeing
 * with the other two. `GET /dashboard` refused an unknown word from 7 September 2026;
 * `GET /accounts/variations` and `GET /accounts/:id/performance` went on landing it on
 * `1y`, which is the same silence the dashboard's own change was about: a caller asked
 * for a period, was answered for another one, and nothing in the payload said which.
 * The reader of the Performance tab compares a figure over a week with a figure over a
 * year without knowing they are doing it.
 *
 * Absent is not unknown, and the two are deliberately not treated alike. A request that
 * names no window is asking for the route's default and gets it, which is why the
 * default is a parameter here: it belongs to the route and not to this function. Only a
 * value that was typed and cannot be honoured is refused, and an empty `?window=` is
 * read as unspoken, as `GET /dashboard` has always read it.
 *
 * The accepted set is `TIME_WINDOWS` and it is enumerated in the refusal from that very
 * list, so a window added to the shared package is served, or named as accepted, without
 * a second list to remember.
 */
export function windowAsked(sent: string | undefined, whenAbsent: TimeWindow): TimeWindow {
  if (!sent) return whenAbsent;
  if ((TIME_WINDOWS as readonly string[]).includes(sent)) return sent as TimeWindow;
  throw new BadRequestException(msgWith('accounts.unknownWindow', [sent, TIME_WINDOWS.join(', ')]));
}
