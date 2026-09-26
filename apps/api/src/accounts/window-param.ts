import { BadRequestException } from '@nestjs/common';
import { TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
import { msgWith } from '../common/errors';

/**
 * The time window a request asked for: this route's default when it named none, the named
 * one when the application really serves it, and a refusal otherwise.
 *
 * Every route that takes `?window=` reads it here rather than each for itself. Landing an
 * unknown word on a default answers a caller for a period they did not ask about and says
 * nothing about it, so the reader compares a figure over a week with one over a year
 * without knowing.
 *
 * Absent is not unknown: a request naming no window asks for the route's default and gets
 * it, which is why the default is a parameter belonging to the route rather than to this
 * function. An empty `?window=` reads as unspoken, and only a value that was typed and
 * cannot be honoured is refused.
 *
 * The accepted set is `TIME_WINDOWS`, enumerated in the refusal from that same list, so a
 * window added to the shared package needs no second list.
 */
export function windowAsked(sent: string | undefined, whenAbsent: TimeWindow): TimeWindow {
  if (!sent) return whenAbsent;
  if ((TIME_WINDOWS as readonly string[]).includes(sent)) return sent as TimeWindow;
  throw new BadRequestException(msgWith('accounts.unknownWindow', [sent, TIME_WINDOWS.join(', ')]));
}
