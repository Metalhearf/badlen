import { Decimal } from 'decimal.js';
import { ymd } from './day.js';
import { DEFAULT_LOCALE, pick, type Locale, type Localized } from './locale.js';
import { pctChange } from './money.js';

/**
 * Time windows offered on the dashboard.
 *
 * The keys are stored: `'24h'` is what a reader's saved default period reads, so it keeps
 * its spelling although the label above it now says one day.
 */
export const TIME_WINDOWS = [
  '24h',
  '7d',
  '1m',
  '3m',
  'ytd',
  '1y',
  '2y',
  '3y',
  '5y',
  'all',
] as const;
export type TimeWindow = (typeof TIME_WINDOWS)[number];

/** Chip labels for the window selector, kept as short as the chip is narrow. */
const WINDOW_SHORT: Localized<Record<TimeWindow, string>> = {
  fr: {
    '24h': '1J',
    '7d': '7J',
    '1m': '1M',
    '3m': '3M',
    ytd: 'YTD',
    '1y': '1A',
    '2y': '2A',
    '3y': '3A',
    '5y': '5A',
    all: 'Tout',
  },
  en: {
    '24h': '1D',
    '7d': '7D',
    '1m': '1M',
    '3m': '3M',
    ytd: 'YTD',
    '1y': '1Y',
    '2y': '2Y',
    '3y': '3Y',
    '5y': '5Y',
    all: 'All',
  },
};

/** Spelt-out labels, for the preference picker where there is room. */
const WINDOW_LONG: Localized<Record<TimeWindow, string>> = {
  fr: {
    '24h': '1 jour',
    '7d': '7 jours',
    '1m': '1 mois',
    '3m': '3 mois',
    ytd: 'Depuis janvier',
    '1y': '1 an',
    '2y': '2 ans',
    '3y': '3 ans',
    '5y': '5 ans',
    all: 'Tout',
  },
  en: {
    '24h': '1 day',
    '7d': '7 days',
    '1m': '1 month',
    '3m': '3 months',
    ytd: 'Year to date',
    '1y': '1 year',
    '2y': '2 years',
    '3y': '3 years',
    '5y': '5 years',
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
 * `months` before `now`, with the day of the month clamped to the length of the target
 * month: a month before 31 March is 28 February, not 3 March.
 *
 * `setUTCMonth(m - 1)` on a 31st asks for a "31 February", which JavaScript rolls forward
 * into the next month, pushing the start of a window one to three days late so that a
 * window labelled one month covers 28 days. Which days overflow is not guessable, and
 * perf.test.ts names them one by one. Clamping is the convention a reader expects
 * (date-fns `subMonths`, Temporal `constrain`).
 *
 * The repository's one answer to "N months before D": the API's `subMonths` and
 * `addMonths` are UTC-named aliases of it, and a negative `months` walks forward under
 * the same rule.
 */
export function monthsBefore(now: Date, months: number): Date {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() - months;
  // Day 0 of the following month is the last day of the target month.
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(
      year,
      month,
      Math.min(now.getUTCDate(), lastDay),
      now.getUTCHours(),
      now.getUTCMinutes(),
      now.getUTCSeconds(),
      now.getUTCMilliseconds(),
    ),
  );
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
      return monthsBefore(now, 1);
    case '3m':
      return monthsBefore(now, 3);
    case 'ytd':
      return new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
    case '1y':
      // 29 February has no counterpart a year back; clamping lands on the 28th.
      return monthsBefore(now, 12);
    case '2y':
      return monthsBefore(now, 24);
    case '3y':
      return monthsBefore(now, 36);
    case '5y':
      return monthsBefore(now, 60);
    case 'all':
      return null;
  }
}

export interface SeriesPoint {
  date: string | Date;
  value: Decimal.Value;
}

/**
 * Money the reader themselves moved across the boundary of what the series values, on the
 * day it moved. Positive is money in, and the sign is the only difference between a
 * deposit and a withdrawal anywhere below.
 *
 * Never a market move: a price that doubles is not a flow, and a flow is not a gain.
 */
export interface PeriodFlow {
  date: string | Date;
  amount: Decimal.Value;
}

export interface WindowChange {
  startValue: string;
  endValue: string;
  /**
   * The day the figures are really measured from, when the series does not reach back to
   * the start of the window asked for; null when the window is covered.
   *
   * Named rather than dropped: the figures are right about the days they cover, and it is
   * the label beside them that cannot stand, since every new reader's history is younger
   * than the chips above it.
   */
  from: string | null;
  /** Net of the flows counted inside the period. '0' when none were handed in. */
  contributions: string;
  /** The gain: what the value did, less what the reader put in or took out. */
  abs: string;
  /**
   * The capital that was really at work: `V_start + SUM(w_i * C_i)`, the denominator
   * `pct` divides `abs` by.
   *
   * Handed back because it is the only thing that lets two of these add up. Modified
   * Dietz is additive over its two halves and nothing else: a group's return is the sum
   * of the gains over the sum of the invested capital, never the average of the
   * percentages, which would give a hundred-euro line the same say as a hundred-thousand
   * one.
   */
  invested: string;
  pct: number;
}

/**
 * The change of a value series over a window, net of the reader's own flows. The baseline
 * is the last point at or before the window start, which handles sparse daily snapshots.
 *
 * `flows` are the deposits and withdrawals that landed inside the period; their net is
 * subtracted, because a reader who transfers 10 000 in has not gained 10 000.
 *
 * The ratio is Modified Dietz, the industry form:
 *
 *     R = (V_end - V_start - C) / (V_start + SUM(w_i * C_i)),  w_i = (T - t_i) / T
 *
 * the gain over the capital that was really at work, each contribution weighted by the
 * share of the period it was there for. Dividing by the opening value alone would credit
 * a December deposit with a whole year of return, and dividing by opening plus the full
 * contributions would charge it one; perf.test.ts pins the difference between the three.
 *
 * `T` runs from the baseline point to the last point and not from the window's nominal
 * start, because `V_start` is what the baseline point was worth. Flows on the baseline
 * day are already inside `V_start`.
 *
 * The denominator's sign is dropped (`pctChange` divides by `|base|`), so a net worth in
 * the red climbing towards zero reads as the gain it is.
 *
 * `w` is the shortcut to measure from, or the instant itself for a period the reader gave
 * two days for, where there is no window to derive one from. Null is everything on file.
 * The upper end is the last point handed in either way, so a period that ends in the past
 * is a series already clipped to it.
 */
export function computeWindowChange(
  points: SeriesPoint[],
  w: TimeWindow | Date | null,
  now: Date,
  flows: PeriodFlow[] = [],
): WindowChange | null {
  if (points.length === 0) return null;
  const sorted = [...points].sort((a, b) => asTime(a.date) - asTime(b.date));
  const end = sorted[sorted.length - 1]!;
  const start = w instanceof Date || w === null ? w : windowStart(now, w);

  let baseline = sorted[0]!;
  if (start) {
    const startTime = start.getTime();
    const atOrBefore = sorted.filter((p) => asTime(p.date) <= startTime);
    baseline = atOrBefore.length > 0 ? atOrBefore[atOrBefore.length - 1]! : sorted[0]!;
  }

  const startValue = new Decimal(baseline.value);
  const endValue = new Decimal(end.value);

  const from = asTime(baseline.date);
  const to = asTime(end.date);
  const span = to - from;
  let contributions = new Decimal(0);
  let weighted = new Decimal(0);
  for (const flow of flows) {
    const at = asTime(flow.date);
    if (at <= from || at > to) continue;
    const amount = new Decimal(flow.amount);
    contributions = contributions.plus(amount);
    // span is strictly positive here: `at` cannot be both after `from` and at or
    // before `to` unless the two points are apart.
    weighted = weighted.plus(amount.mul(to - at).div(span));
  }

  const gain = endValue.minus(startValue).minus(contributions);
  const invested = startValue.plus(weighted);
  return {
    startValue: startValue.toString(),
    endValue: endValue.toString(),
    // Only when the measure is shorter than the chip. A baseline older than the window
    // is the best reading of what the value was on the window's first day, so the period
    // holds; a baseline inside it means nothing was recorded before that day.
    from: start !== null && from > start.getTime() ? ymd(new Date(from)) : null,
    contributions: contributions.toString(),
    abs: gain.toString(),
    invested: invested.toString(),
    pct: pctChange(invested, invested.plus(gain)),
  };
}

function asTime(d: string | Date): number {
  return d instanceof Date ? d.getTime() : new Date(d).getTime();
}
