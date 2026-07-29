import { Decimal } from 'decimal.js';
import { DEFAULT_LOCALE, pick, type Locale, type Localized } from './locale.js';
import { pctChange } from './money.js';

/** Time windows offered on the dashboard. */
export const TIME_WINDOWS = ['24h', '7d', '1m', '3m', 'ytd', '1y', 'all'] as const;
export type TimeWindow = (typeof TIME_WINDOWS)[number];

/** Chip labels for the window selector, kept as short as the chip is narrow. */
const WINDOW_SHORT: Localized<Record<TimeWindow, string>> = {
  fr: { '24h': '24h', '7d': '7J', '1m': '1M', '3m': '3M', ytd: 'YTD', '1y': '1A', all: 'Tout' },
  en: { '24h': '24h', '7d': '7D', '1m': '1M', '3m': '3M', ytd: 'YTD', '1y': '1Y', all: 'All' },
};

/** Spelt-out labels, for the preference picker where there is room. */
const WINDOW_LONG: Localized<Record<TimeWindow, string>> = {
  fr: {
    '24h': '24 heures',
    '7d': '7 jours',
    '1m': '1 mois',
    '3m': '3 mois',
    ytd: 'Depuis janvier',
    '1y': '1 an',
    all: 'Tout',
  },
  en: {
    '24h': '24 hours',
    '7d': '7 days',
    '1m': '1 month',
    '3m': '3 months',
    ytd: 'Year to date',
    '1y': '1 year',
    all: 'All',
  },
};

export function windowLabelShort(w: TimeWindow, locale: Locale = DEFAULT_LOCALE): string {
  return pick(WINDOW_SHORT, locale)[w];
}

export function windowLabelLong(w: TimeWindow, locale: Locale = DEFAULT_LOCALE): string {
  return pick(WINDOW_LONG, locale)[w];
}

/**
 * Start instant of a window relative to `now`. `all` returns null (no lower bound).
 * `now` is injected so the function is deterministic and testable.
 */
export function windowStart(now: Date, w: TimeWindow): Date | null {
  const d = new Date(now.getTime());
  switch (w) {
    case '24h':
      d.setUTCHours(d.getUTCHours() - 24);
      return d;
    case '7d':
      d.setUTCDate(d.getUTCDate() - 7);
      return d;
    case '1m':
      d.setUTCMonth(d.getUTCMonth() - 1);
      return d;
    case '3m':
      d.setUTCMonth(d.getUTCMonth() - 3);
      return d;
    case 'ytd':
      return new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
    case '1y':
      d.setUTCFullYear(d.getUTCFullYear() - 1);
      return d;
    case 'all':
      return null;
  }
}

export interface SeriesPoint {
  date: string | Date;
  value: Decimal.Value;
}

export interface WindowChange {
  startValue: string;
  endValue: string;
  abs: string;
  pct: number;
}

/**
 * Compute the change of a value series over a window.
 * The baseline is the last point at or before the window start (or the first point if none),
 * which correctly handles sparse daily snapshots.
 */
export function computeWindowChange(
  points: SeriesPoint[],
  w: TimeWindow,
  now: Date,
): WindowChange | null {
  if (points.length === 0) return null;
  const sorted = [...points].sort((a, b) => asTime(a.date) - asTime(b.date));
  const end = sorted[sorted.length - 1]!;
  const start = windowStart(now, w);

  let baseline = sorted[0]!;
  if (start) {
    const startTime = start.getTime();
    const atOrBefore = sorted.filter((p) => asTime(p.date) <= startTime);
    baseline = atOrBefore.length > 0 ? atOrBefore[atOrBefore.length - 1]! : sorted[0]!;
  }

  const startValue = new Decimal(baseline.value);
  const endValue = new Decimal(end.value);
  return {
    startValue: startValue.toString(),
    endValue: endValue.toString(),
    abs: endValue.minus(startValue).toString(),
    pct: pctChange(startValue, endValue),
  };
}

function asTime(d: string | Date): number {
  return d instanceof Date ? d.getTime() : new Date(d).getTime();
}
