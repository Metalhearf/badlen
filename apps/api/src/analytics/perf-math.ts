import { round2 } from '@badlen/shared';
import { monthKey } from '../common/date-utc';
import { lotSign, type LotRow } from '../common/lot-quantity';
import type { AnnualPerfRow } from './dto';

/**
 * The performance page's arithmetic, from month ends and dated flows to its figures. No
 * database, clock, locale or decorator, because `tools/demo-series.mjs` imports it too.
 */

/**
 * The annual risk-free rate for the Sharpe ratio, in percent: a placeholder naming no
 * maturity, overridden by `?rate=`. The response carries the rate it used.
 */
export const DEFAULT_RISK_FREE_PCT = 2;

/** Keep only the last row of each YYYY-MM (input must be ascending by date). */
export function lastPerMonth<T extends { date: Date }>(rows: T[]): T[] {
  const byMonth = new Map<string, T>();
  for (const row of rows) {
    byMonth.set(monthKey(row.date), row);
  }
  return [...byMonth.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
}

/** One point per calendar month, with that month's flows read onto it. */
export function monthGrid(
  points: { date: Date; net: number; invested: number }[],
  flows: DatedFlows,
): PerfMonth[] {
  return points.map((p, i) => {
    const key = monthKey(p.date);
    const to = p.date.getTime();
    // Without a point before it, the period opens at the end of the previous calendar month.
    const from =
      points[i - 1]?.date.getTime() ?? Date.UTC(p.date.getUTCFullYear(), p.date.getUTCMonth(), 0);
    let weightedContrib = 0;
    for (const f of flows.datedByMonth.get(key) ?? []) {
      // w = (to - day) / (to - from): paid in on the point's day, a euro weighs nothing.
      const weight = to > from ? (to - f.date.getTime()) / (to - from) : 0;
      weightedContrib += f.signed * Math.min(1, Math.max(0, weight));
    }
    return {
      date: p.date,
      monthKey: key,
      net: p.net,
      invested: p.invested,
      contrib: flows.byMonth.get(key) ?? 0,
      weightedContrib,
    };
  });
}

/** One month end of the grid the whole page is chained on. */
export interface PerfMonth {
  date: Date;
  monthKey: string;
  net: number;
  invested: number;
  contrib: number;
  weightedContrib: number;
}

/** The dated money-in, read off the lots, the three ways the page asks for it. */
export interface DatedFlows {
  /** YYYY-MM -> net amount. */
  byMonth: Map<string, number>;
  /** YYYY-MM -> each flow and its day, for `monthGrid` to weigh over the period it closes. */
  datedByMonth: Map<string, { date: Date; signed: number }[]>;
  byYear: Map<number, number>;
  total: number;
}

/** Net investment contributions: a buy is money in (+), a sell is money out (-). */
export function datedFlows(trades: LotRow[], heldAssetIds: Set<string>): DatedFlows {
  const byMonth = new Map<string, number>();
  const datedByMonth = new Map<string, { date: Date; signed: number }[]>();
  const byYear = new Map<number, number>();
  let total = 0;
  for (const t of trades) {
    // A security no longer held is not in the value series.
    if (!t.assetId || !heldAssetIds.has(t.assetId)) continue;
    const amount = Math.abs(Number(t.amount.toString()));
    const signed = lotSign(t.side) * amount;
    total += signed;
    const key = monthKey(t.date);
    byMonth.set(key, (byMonth.get(key) ?? 0) + signed);
    const year = t.date.getUTCFullYear();
    byYear.set(year, (byYear.get(year) ?? 0) + signed);
    const dated = datedByMonth.get(key) ?? [];
    dated.push({ date: t.date, signed });
    datedByMonth.set(key, dated);
  }
  return { byMonth, datedByMonth, byYear, total };
}

/**
 * Monthly investment return, Modified Dietz:
 * r[m] = (V[m] - V[m-1] - C[m]) / (V[m-1] + W[m]), where W is the month's flows each
 * weighted by the share of the period since the previous point it stayed invested. Null if the denominator is
 * not positive.
 *
 * W and not C/2, which would be the simple Dietz: on a book being built that is no
 * rounding difference, because the months where a portfolio is created are the months
 * where the starting value is small and the flow is large.
 */
function dietzReturns(months: PerfMonth[], firstContribIdx: number): (number | null)[] {
  return months.map((m, i) => {
    const prev = i > 0 ? months[i - 1] : undefined;
    if (prev === undefined || firstContribIdx < 0 || i < firstContribIdx) return null;
    const denom = prev.invested + m.weightedContrib;
    if (denom <= 0) return null;
    return (m.invested - prev.invested - m.contrib) / denom;
  });
}

/**
 * The monthly returns chained, then annualized over the days the chain spans, not over
 * their count: the last month is partial and a dropped month still elapsed.
 */
function chainedTwr(months: PerfMonth[], returns: (number | null)[]): number | null {
  const chained = returns.filter((r): r is number => r !== null);
  let ttwrTotal = 1;
  for (const r of chained) ttwrTotal *= 1 + r;
  ttwrTotal -= 1;
  const spanDays = ttwrSpanDays(months, returns);
  return spanDays !== null && spanDays > 0 ? Math.pow(1 + ttwrTotal, 365 / spanDays) - 1 : null;
}

/**
 * The sample deviation (n-1) of the monthly returns, times sqrt(12). Whole months only: a
 * partial trailing month scaled as whole would lower the spread. Null under two months,
 * since zero would read as perfect stability.
 */
function annualVolatility(months: PerfMonth[], returns: (number | null)[]): number | null {
  const wholeMonthReturns = trailingMonthIsPartial(months) ? returns.slice(0, -1) : returns;
  const volSample = wholeMonthReturns.filter((r): r is number => r !== null);
  return volSample.length >= 2 ? stdev(volSample) * Math.sqrt(12) * 100 : null;
}

/**
 * Annual IRR over the investment era only, from dated lots alone. On a calendar grid, not
 * the sampled points, since k in (1+i)^k must count months elapsed; each flow is taken as
 * paid on its month's last day.
 */
function annualIrr(
  flows: DatedFlows,
  firstContribKey: string | null,
  months: PerfMonth[],
  investedValue: number,
): number | null {
  if (!(flows.total > 0) || !firstContribKey) return null;
  const lastMonth = months.at(-1);
  if (lastMonth === undefined) return null;
  const cashflows: number[] = [];
  for (let key = firstContribKey; key <= lastMonth.monthKey; key = addMonthKey(key, 1)) {
    cashflows.push(-(flows.byMonth.get(key) ?? 0));
  }
  const last = cashflows.pop();
  if (last === undefined) return null;
  cashflows.push(last + investedValue);
  // One point is a money-in and a value on the same day: no time, so no rate.
  const monthlyIrr = cashflows.length >= 2 ? solveIrr(cashflows) : null;
  if (monthlyIrr === null) return null;
  const annual = Math.pow(1 + monthlyIrr, 12) - 1;
  return Number.isFinite(annual) ? round2(annual * 100) : null;
}

interface YearBounds {
  firstNet: number;
  endNet: number;
  firstInvested: number;
  endInvested: number;
  firstContrib: number;
}

// Annual whole-portfolio table over the FULL history: start and end are net worth,
// `gainEur` is the equity market gain, `apports` the rest of the net-worth change
// (household savings and every move outside the invested bucket), and `perfPct` the
// organic equity gain over the starting net worth.
export function annualTable(
  months: PerfMonth[],
  contribByYear: Map<number, number>,
  flowsKnown: boolean,
): AnnualPerfRow[] {
  const bounds = new Map<number, YearBounds>();
  for (const m of months) {
    const year = m.date.getUTCFullYear();
    const b = bounds.get(year);
    if (b === undefined) {
      bounds.set(year, {
        firstNet: m.net,
        endNet: m.net,
        firstInvested: m.invested,
        endInvested: m.invested,
        firstContrib: m.contrib,
      });
    } else {
      b.endNet = m.net;
      b.endInvested = m.invested;
    }
  }
  return [...bounds.entries()]
    .sort(([a], [b]) => a - b)
    .map(([year, b]) => {
      const previous = bounds.get(year - 1);
      const endNet = b.endNet;
      const startNet = previous?.endNet ?? b.firstNet;
      const endInvested = b.endInvested;
      const startInvested = previous?.endInvested ?? b.firstInvested;
      // The first point's value already holds its month's money-in.
      const contributions = (contribByYear.get(year) ?? 0) - (previous ? 0 : b.firstContrib);
      // Without lots a market gain cannot be told from money paid in.
      const gainEur = flowsKnown ? endInvested - startInvested - contributions : null;
      const householdFlow = gainEur === null ? null : endNet - startNet - gainEur;
      const perfPct = gainEur !== null && startNet > 0 ? round2((gainEur / startNet) * 100) : null;
      return {
        year,
        start: round2(startNet),
        end: round2(endNet),
        perfPct,
        gainEur: gainEur === null ? null : round2(gainEur),
        apports: householdFlow === null ? null : round2(householdFlow),
      };
    });
}

/**
 * The days a chain of monthly returns spans: from the point before its first return to the
 * point of its last, null months inside included. Null when nothing is chained.
 */
export function ttwrSpanDays(months: { date: Date }[], returns: (number | null)[]): number | null {
  const first = returns.findIndex((r) => r !== null);
  if (first < 1) return null;
  let last = -1;
  for (let i = returns.length - 1; i >= first; i -= 1) {
    if (returns[i] !== null) {
      last = i;
      break;
    }
  }
  const fromMonth = months[first - 1];
  const toMonth = months[last];
  if (fromMonth === undefined || toMonth === undefined) return null;
  const from = fromMonth.date.getTime();
  const to = toMonth.date.getTime();
  return to > from ? (to - from) / 86_400_000 : null;
}

/**
 * Whether the last return covers less than a whole month (the running month, its point
 * being today). Asks whether a month elapsed, not the day: a history may sit on the 1st.
 * The day is clamped to the next month's length, so 31 January to 28 February is whole.
 */
export function trailingMonthIsPartial(months: { date: Date }[]): boolean {
  const previous = months.at(-2);
  const latest = months.at(-1);
  if (previous === undefined || latest === undefined) return false;
  const prev = previous.date;
  const last = latest.date;
  const year = prev.getUTCFullYear();
  const month = prev.getUTCMonth();
  const daysInNext = new Date(Date.UTC(year, month + 2, 0)).getUTCDate();
  const aMonthOn = Date.UTC(year, month + 1, Math.min(prev.getUTCDate(), daysInNext));
  return last.getTime() < aMonthOn;
}

/** `YYYY-MM` plus n calendar months, so a cashflow grid can step over a missing month. */
function addMonthKey(key: string, n: number): string {
  const year = Number(key.slice(0, 4));
  const month = Number(key.slice(5, 7));
  return monthKey(new Date(Date.UTC(year, month - 1 + n, 1)));
}

// Sample standard deviation (n-1). Callers ensure at least 2 points.
function stdev(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1);
  return Math.sqrt(variance);
}

// Monthly IRR by bisection: find i where NPV(cashflows) = 0. Returns null if no
// sign change can be bracketed or the search does not converge.
function solveIrr(cashflows: number[]): number | null {
  const npv = (i: number) => cashflows.reduce((acc, cf, k) => acc + cf / Math.pow(1 + i, k), 0);
  // Walk the lower bracket toward 0 until the NPV is finite: near -100%/month, (1+i)^k
  // underflows over a long history.
  let lo = -0.9;
  let hi = 1.0;
  let fLo = npv(lo);
  let shrink = 0;
  while (!Number.isFinite(fLo) && shrink < 40) {
    lo /= 2;
    fLo = npv(lo);
    shrink += 1;
  }
  let fHi = npv(hi);
  let expand = 0;
  while (fLo * fHi > 0 && hi < 100 && expand < 20) {
    hi *= 2;
    fHi = npv(hi);
    expand += 1;
  }
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || fLo * fHi > 0) return null;
  let mid = 0;
  for (let iter = 0; iter < 200; iter += 1) {
    mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (!Number.isFinite(fMid)) return null;
    if (Math.abs(fMid) < 1e-7) return mid;
    // The sign test reads fLo alone.
    if (fLo * fMid < 0) {
      hi = mid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return mid;
}

/** The four figures of the performance page, and the returns every chart of it is drawn from. */
export interface PerfMeasures {
  /** Modified Dietz, one per month of the grid; null before the first purchase. */
  returns: (number | null)[];
  /** The first month at or after the first purchase, or -1 when the book has none. */
  firstContribIdx: number;
  /** Annual internal rate of return, in percent. */
  tri: number | null;
  /** Annualized true time-weighted return, in percent. */
  ttwr: number | null;
  /** Annualized dispersion of the monthly returns, in percent. */
  volatility: number | null;
  sharpe: number | null;
}

/**
 * From a month grid and its flows to the four figures, in one function because they chain
 * on each other. The Sharpe divides unrounded figures, never printed ones.
 */
export function derivedMeasures(
  months: PerfMonth[],
  flows: DatedFlows,
  investedValue: number,
  riskFreePct: number,
): PerfMeasures {
  const firstContribKey = [...flows.byMonth.keys()].sort()[0] ?? null;
  const firstContribIdx = firstContribKey
    ? months.findIndex((m) => m.monthKey >= firstContribKey)
    : -1;

  const returns = dietzReturns(months, firstContribIdx);
  const annualizedTtwr = chainedTwr(months, returns);
  const volatility = annualVolatility(months, returns);
  const sharpe =
    volatility !== null && volatility > 0 && annualizedTtwr !== null
      ? round2((annualizedTtwr * 100 - riskFreePct) / volatility)
      : null;

  return {
    returns,
    firstContribIdx,
    tri: annualIrr(flows, firstContribKey, months, investedValue),
    ttwr: annualizedTtwr === null ? null : round2(annualizedTtwr * 100),
    volatility: volatility === null ? null : round2(volatility),
    sharpe,
  };
}
