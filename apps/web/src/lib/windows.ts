import { TIME_WINDOWS, windowLabelLong, windowLabelShort, type TimeWindow } from '@badlen/shared';
import { activeLocale } from './format';

/**
 * Time window labels in the reader's language. Built on each call rather than
 * frozen at import time, because the language can change without a reload.
 */
export function windowLabelsShort(): Record<TimeWindow, string> {
  const locale = activeLocale();
  return Object.fromEntries(TIME_WINDOWS.map((w) => [w, windowLabelShort(w, locale)])) as Record<
    TimeWindow,
    string
  >;
}

export function windowLabelsLong(): Record<TimeWindow, string> {
  const locale = activeLocale();
  return Object.fromEntries(TIME_WINDOWS.map((w) => [w, windowLabelLong(w, locale)])) as Record<
    TimeWindow,
    string
  >;
}
