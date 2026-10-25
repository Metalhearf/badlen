import { BadRequestException } from '@nestjs/common';
import { isRealDay, windowStart, type TimeWindow } from '@badlen/shared';
import { msg } from '../common/errors';
import { windowAsked } from './window-param';

/**
 * The period a request asked for: a shortcut, or the two days the reader typed. The
 * window travels on so an answer can say which shortcut it is of; null for a plage.
 *
 * `end` is null for a shortcut, which runs to now; for a plage it is the last instant of
 * the last day. Naming both shapes is refused rather than resolved by precedence.
 */
export interface AskedPeriod {
  /** The shortcut asked for, and null when two days were named instead. */
  window: TimeWindow | null;
  /** Lower bound, and null for everything on file. */
  start: Date | null;
  /** Upper bound, and null for "up to now". */
  end: Date | null;
}

/** A shortcut as a period, for the callers that serve no plage and for tests. */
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
  // The same refusals the operations list makes. `isRealDay` because `2026-02-31` rolls
  // forward to 3 March rather than failing.
  if (!isRealDay(from)) throw new BadRequestException(msg('period.fromFormat'));
  if (!isRealDay(to)) throw new BadRequestException(msg('period.toFormat'));
  if (from > to) throw new BadRequestException(msg('period.reversed'));
  return {
    window: null,
    start: new Date(`${from}T00:00:00.000Z`),
    end: new Date(`${to}T23:59:59.999Z`),
  };
}
