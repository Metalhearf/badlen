import { monthsBefore } from '@badlen/shared';

export { ymd, monthKey } from '@badlen/shared';

/** Today, aligned to UTC midnight. */
export function utcToday(): Date {
  return startOfUtcDay(new Date());
}

/** 00:00:00.000 UTC. */
export function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
}

/** 23:59:59.999 UTC. */
export function endOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

/** First day of the UTC month (00:00:00.000). */
export function firstOfMonthUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0));
}

/** Last day of the UTC month (23:59:59.999). */
export function lastOfMonthUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 23, 59, 59, 999));
}

/** Goes forward `n` months keeping the UTC time, with the day clamped. */
export function addMonths(d: Date, n: number): Date {
  return monthsBefore(d, -n);
}

/** Goes back `n` months, the day clamped: a month before 31 March is 28 February. */
export function subMonths(d: Date, n: number): Date {
  return monthsBefore(d, n);
}
