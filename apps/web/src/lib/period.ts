import { windowStart, type TimeWindow } from '@badlen/shared';
import { formatDate } from './preferences';
import { windowLabelsLong } from './windows';

/**
 * What a period control is set to: one of the ten shortcuts, or two days the reader typed.
 *
 * Two shapes rather than an eleventh `TimeWindow`. A shortcut is a sliding window with no
 * bounds of its own, which is why it can be stored as the account's default period and why
 * eighteen files read one; a plage is two days and is neither. Adding `custom` to that
 * union would hand every one of those files a value with no window behind it, the Settings
 * default among them, where "between these two days" is no answer to "which period do you
 * usually want to open on".
 *
 * So `TimeWindow` keeps meaning exactly what it meant, and only the screens that offer the
 * plage carry the second shape.
 *
 * The shortcut side is those ten unless a screen says otherwise: /budget offers four
 * periods of its own, '6m' among them, which no other screen has.
 */
export type Period<W extends string = TimeWindow> =
  { kind: 'window'; window: W } | { kind: 'range'; from: string; to: string };

/** A shortcut as a period, for the callers that have no plage to offer. */
export const overWindow = (window: TimeWindow): Period => ({ kind: 'window', window });

/** What tells two periods apart in a query key. */
export function periodKey(p: Period): string {
  return p.kind === 'window' ? p.window : `${p.from}:${p.to}`;
}

/** How a route is asked for a period. The two shapes are exclusive, and the API refuses both at once. */
export function periodQuery(p: Period): string {
  return p.kind === 'window' ? `window=${p.window}` : `from=${p.from}&to=${p.to}`;
}

/**
 * The instants a period covers, for the routes that measure dated rows rather than a
 * day-grained curve. Null is no bound on that side.
 *
 * The plage is read in UTC and its last day is included, as everything else that turns a
 * day into an instant here does (`ymd`, `windowStart`): a reader who types the 4th of
 * August means the whole of it, and a bound at its midnight would drop that day's
 * operations without saying so.
 */
export function periodBounds(p: Period, now = new Date()): { from: Date | null; to: Date | null } {
  if (p.kind === 'window') return { from: windowStart(now, p.window), to: null };
  return { from: new Date(`${p.from}T00:00:00.000Z`), to: new Date(`${p.to}T23:59:59.999Z`) };
}

/**
 * What the period reads as: the shortcut spelt out, or the two days in the notation the
 * reader chose in their preferences.
 *
 * One function because two screens say it, the selector's trigger and the ring's heading
 * under it, and a period named two ways on one page is two periods to a reader.
 */
export function periodLabel(p: Period): string {
  return p.kind === 'window'
    ? windowLabelsLong()[p.window]
    : `${formatDate(p.from)} – ${formatDate(p.to)}`;
}
