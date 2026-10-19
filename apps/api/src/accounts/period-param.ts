import { BadRequestException } from '@nestjs/common';
import { isRealDay, windowStart, type TimeWindow } from '@badlen/shared';
import { msg } from '../common/errors';
import { windowAsked } from './window-param';

/**
 * The period a request asked for, resolved to the two instants every service measures
 * between: a shortcut, or the two days the reader typed.
 *
 * Resolved here and not in the services, because a shortcut and a plage differ in exactly
 * one place — where the lower bound comes from — and every other line of those services
 * is the same for both. The window travels on as well, so an answer can still say which
 * shortcut it is of; null is what it says of a plage.
 *
 * `end` is null for a shortcut: a sliding window runs to now, and a bound of "now" would
 * be a second clock beside the one the series is read with. For a plage it is the last
 * instant of the last day, because a reader who names the 4th means the whole of it.
 *
 * The two shapes are exclusive and naming both is refused rather than resolved by
 * precedence: a caller sending a window and two days is asking two questions, and
 * answering the one we prefer would answer the other in silence (`windowAsked`'s own
 * rule, and the reason it exists).
 */
export interface AskedPeriod {
  /** The shortcut asked for, and null when two days were named instead. */
  window: TimeWindow | null;
  /** Lower bound, and null for everything on file. */
  start: Date | null;
  /** Upper bound, and null for "up to now". */
  end: Date | null;
}

/**
 * A shortcut as a period, for the callers that serve no plage and for the tests that
 * name a window.
 */
export const overWindow = (window: TimeWindow): AskedPeriod => ({
  window,
  start: windowStart(new Date(), window),
  end: null,
});

export function periodAsked(
  sent: { window?: string; from?: string; to?: string },
  whenAbsent: TimeWindow,
): AskedPeriod {
  const from = sent.from || undefined;
  const to = sent.to || undefined;
  if (!from && !to) {
    const window = windowAsked(sent.window, whenAbsent);
    return { window, start: windowStart(new Date(), window), end: null };
  }
  if (sent.window) throw new BadRequestException(msg('period.windowAndRange'));
  if (!from || !to) throw new BadRequestException(msg('period.halfRange'));
  // The same three refusals the operations list already makes of the same two
  // parameters, under the same sentences: it is the same mistake on another route.
  // `isRealDay` and not the shape alone, because `2026-02-31` is shaped like a day and
  // rolls forward to 3 March rather than failing.
  if (!isRealDay(from)) throw new BadRequestException(msg('period.fromFormat'));
  if (!isRealDay(to)) throw new BadRequestException(msg('period.toFormat'));
  if (from > to) throw new BadRequestException(msg('period.reversed'));
  return {
    window: null,
    start: new Date(`${from}T00:00:00.000Z`),
    end: new Date(`${to}T23:59:59.999Z`),
  };
}
