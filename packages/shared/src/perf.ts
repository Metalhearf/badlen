import { Decimal } from 'decimal.js';
import { pctChange } from './money.js';

/** Time windows offered on the dashboard, -style. */
export const TIME_WINDOWS = ['24h', '7d', '1m', '3m', 'ytd', '1y', 'all'] as const;
export type TimeWindow = (typeof TIME_WINDOWS)[number];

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

/** Unrealised gain of a position: current value vs cost basis. */
export function positionGain(
  currentValue: Decimal.Value,
  costBasis: Decimal.Value,
): { abs: string; pct: number } {
  const cur = new Decimal(currentValue);
  const cost = new Decimal(costBasis);
  return { abs: cur.minus(cost).toString(), pct: pctChange(cost, cur) };
}

function asTime(d: string | Date): number {
  return d instanceof Date ? d.getTime() : new Date(d).getTime();
}
