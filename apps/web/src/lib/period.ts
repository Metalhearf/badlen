import { windowStart, type TimeWindow } from '@badlen/shared';
import { formatDate } from './preferences';
import { windowLabelsLong } from './windows';

/**
 * What a period control is set to: one of the ten shortcuts, or two days the reader typed.
 * Not an eleventh `TimeWindow`: a shortcut can be the stored default period, read by
 * eighteen files, and "between these two days" is no default. /budget offers its own four,
 * '6m' among them.
 */
export type Period<W extends string = TimeWindow> =
  { kind: 'window'; window: W } | { kind: 'range'; from: string; to: string };

/** A shortcut as a period, for the callers that have no plage to offer. */
export const overWindow = (window: TimeWindow): Period => ({ kind: 'window', window });

/** What tells two periods apart in a query key. */
export function periodKey(p: Period): string {
  return p.kind === 'window' ? p.window : `${p.from}:${p.to}`;
}

/** How a route is asked for a period; the API refuses both shapes at once. */
export function periodQuery(p: Period): string {
  return p.kind === 'window' ? `window=${p.window}` : `from=${p.from}&to=${p.to}`;
}

/**
 * The instants a period covers, for routes measuring dated rows; null is no bound. In UTC,
 * last day included: a reader typing the 4th means the whole of it.
 */
export function periodBounds(p: Period, now = new Date()): { from: Date | null; to: Date | null } {
  if (p.kind === 'window') return { from: windowStart(now, p.window), to: null };
  return { from: new Date(`${p.from}T00:00:00.000Z`), to: new Date(`${p.to}T23:59:59.999Z`) };
}

/**
 * What the period reads as: the shortcut spelt out, or the two days in the reader's
 * notation. Shared by the selector and the ring's heading, so a page names one period.
 */
export function periodLabel(p: Period): string {
  return p.kind === 'window'
    ? windowLabelsLong()[p.window]
    : `${formatDate(p.from)} – ${formatDate(p.to)}`;
}
