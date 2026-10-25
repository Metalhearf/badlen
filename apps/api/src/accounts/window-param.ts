import { BadRequestException } from '@nestjs/common';
import { TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
import { msgWith } from '../common/errors';

/**
 * The time window a request asked for: the route's default when it named none (an empty
 * `?window=` included), the named one when served, and a refusal otherwise. Never a
 * silent default for an unknown word, which would answer for a period nobody asked about.
 */
export function windowAsked(sent: string | undefined, whenAbsent: TimeWindow): TimeWindow {
  if (!sent) return whenAbsent;
  if ((TIME_WINDOWS as readonly string[]).includes(sent)) return sent as TimeWindow;
  throw new BadRequestException(msgWith('accounts.unknownWindow', [sent, TIME_WINDOWS.join(', ')]));
}
