import { Decimal } from 'decimal.js';
import { ymd } from './day.js';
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
 * `months` before `now`, with the day of the month clamped to the length of the
 * target month: a month before 31 March is 28 February, not 3 March.
 *
 * `setUTCMonth(m - 1)` on a 31st asks for a "31 February", which JavaScript rolls
 * forward into the next month. Unclamped, that pushes the start of the window 1 to 3
 * days late, so a window labelled one month covers 28 days, on nine days of an ordinary
 * year and eight of a leap one. Not on every 31st, which is the natural guess and is
 * wrong in both directions: 31 January steps back to a 31 December and 31 August to
 * a 31 July, so neither overflows at all, while 29 and 30 March overflow for `1m`
 * without being a 31st at all. A leap year has fewer of them rather than more, since
 * a 29 February exists for 29 March (`1m`) and 29 May (`3m`) to land on, and the one
 * day it adds is 29 February itself, which has no counterpart a year back. The days
 * are named one by one in perf.test.ts rather than counted here. Clamping is the
 * convention a reader expects (date-fns `subMonths`, Temporal `constrain`).
 *
 * This is the repository's one answer to "N months before D": the API's `subMonths`
 * and `addMonths` (apps/api/src/common/date-utc.ts) are UTC-named aliases of it, and
 * a negative `months` walks forward under the same clamping rule.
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
    case 'all':
      return null;
  }
}

export interface SeriesPoint {
  date: string | Date;
  value: Decimal.Value;
}

/**
 * Money the reader themselves moved across the boundary of what the series values,
 * on the day it moved. Positive is money in, negative money out, and the sign is
 * the only difference between a deposit and a withdrawal anywhere below.
 *
 * Never a market move: a price that doubles is not a flow, and a flow is not a gain.
 * Telling the two apart is the whole subject of this file's `computeWindowChange`.
 */
export interface PeriodFlow {
  date: string | Date;
  amount: Decimal.Value;
}

export interface WindowChange {
  startValue: string;
  endValue: string;
  /**
   * The day the figures are really measured from, when the series does not reach back
   * to the start of the window asked for; null when the window is covered.
   *
   * Named rather than dropped, because the euros and the ratio are right about the days
   * they do cover: a reader who presses "1 an" over a three-week history is told those
   * three weeks, not nothing. What may not stand is the label beside them -- "over the
   * period" without saying which period turns a three-week move into a year's return
   * for every new reader, whose history is always younger than the chips above it.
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
   * It is handed back rather than kept private because it is the only thing that lets
   * two of these add up. Modified Dietz is additive over its two halves and over nothing
   * else: the return of a group of accounts is the sum of their gains over the sum of
   * their invested capital, never the average of their percentages, which would give a
   * hundred-euro line the same say as a hundred-thousand-euro one. A caller totalling a
   * column of returns sums `abs` and sums this.
   */
  invested: string;
  pct: number;
}

/**
 * Compute the change of a value series over a window, net of the reader's own flows.
 *
 * The baseline is the last point at or before the window start (or the first point if none),
 * which correctly handles sparse daily snapshots.
 *
 * `flows` are the deposits and withdrawals that landed inside the period. Their net is
 * subtracted from the euro figure, because a reader who transfers 10 000 in has not
 * gained 10 000: without this the number reads as a performance and is the one thing it
 * is not. Handing in no flow leaves both figures exactly what they were, which is what
 * a series nothing was paid into deserves.
 *
 * The ratio is Modified Dietz, the industry form:
 *
 *     R = (V_end - V_start - C) / (V_start + SUM(w_i * C_i)),  w_i = (T - t_i) / T
 *
 * i.e. the gain over the capital that was really at work, each contribution weighted by
 * the share of the period it was there for: one paid in on the first day counts whole,
 * one paid in on the last day counts for nothing. Dividing by the opening value alone
 * would credit a December deposit with a whole year of return, and dividing by opening
 * plus the full contributions would charge it a whole year of it; this sits between the
 * two on purpose, so the same portfolio does not read better or worse for when its owner
 * happened to buy. The three answers differ, and perf.test.ts pins the difference.
 *
 * `T` runs from the baseline point to the last point, not from the window's nominal
 * start: `V_start` is what the baseline point was worth, so the period the weights
 * describe has to be the one the two values were measured over. Flows on the baseline
 * day itself are already inside `V_start` and are left out for that reason.
 *
 * The denominator's sign is dropped (`pctChange` divides by `|base|`), so the ratio
 * always agrees in sign with the euros beside it: a net worth in the red climbing
 * towards zero reads as the gain it is.
 */
export function computeWindowChange(
  points: SeriesPoint[],
  w: TimeWindow,
  now: Date,
  flows: PeriodFlow[] = [],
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
