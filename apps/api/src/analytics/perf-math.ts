import { round2 } from '@badlen/shared';
import { monthKey } from '../common/date-utc';
import { lotSign, type LotRow } from '../common/lot-quantity';
import type { AnnualPerfRow } from './dto';

/**
 * Everything the performance page computes once its rows are read: month-end values and
 * dated money-in on one side, the four figures and the annual table on the other.
 *
 * It was the lower half of `analytics.service.ts` and it is here because this arithmetic
 * now has two callers. The service is one. The other is `tools/demo-series.mjs`, which
 * freezes the demonstration household into the JSON the front page of `docs/` draws, and
 * which cannot reach a Nest provider: Node strips the types off a `.ts` file on its own and
 * refuses a decorator. So the formulas moved to a file that carries none, and the two
 * callers share them rather than each holding a copy -- a second copy of a Modified Dietz
 * being exactly the thing a page drawn from the product may not have.
 *
 * Nothing here reads a database, a clock or a locale. What it takes is month ends and
 * flows; what it gives back is numbers.
 */

// Minimal shape read from a Trade row: the contributions want the dated amounts.
type TradeRow = LotRow;

/**
 * The annual risk-free rate the Sharpe ratio is measured against, in percent.
 *
 * A placeholder: a real risk-free rate is read at a maturity and moves, and this names no
 * maturity, so `?rate=` takes a better one from any caller. Beside its one reader rather
 * than in `@badlen/shared`, the rule `external-rules.ts` states. The response carries the
 * rate it used and the tile interpolates it, so the two cannot part company.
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

/**
 * One point per calendar month, with that month's flows read onto it.
 *
 * It takes the two figures and not the row they came from: the service reads them out of a
 * stored breakdown, `tools/demo-series.mjs` out of the demonstration model, and what the
 * returns below need is the pair.
 */
export function monthGrid(
  points: { date: Date; net: number; invested: number }[],
  flows: DatedFlows,
): PerfMonth[] {
  return points.map((p) => {
    const key = monthKey(p.date);
    return {
      date: p.date,
      monthKey: key,
      net: p.net,
      invested: p.invested,
      contrib: flows.byMonth.get(key) ?? 0,
      weightedContrib: flows.weightedByMonth.get(key) ?? 0,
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
  /**
   * The same flows weighted by the share of their month they actually spend invested,
   * which is the denominator Modified Dietz asks for. See `dietzReturns`.
   */
  weightedByMonth: Map<string, number>;
  byYear: Map<number, number>;
  total: number;
}

/** Net investment contributions: a buy is money in (+), a sell is money out (-). */
export function datedFlows(trades: TradeRow[], heldAssetIds: Set<string>): DatedFlows {
  const byMonth = new Map<string, number>();
  const weightedByMonth = new Map<string, number>();
  const byYear = new Map<number, number>();
  let total = 0;
  for (const t of trades) {
    // Skip lots of securities no longer held (not in the value series).
    if (!t.assetId || !heldAssetIds.has(t.assetId)) continue;
    const amount = Math.abs(Number(t.amount.toString()));
    const signed = lotSign(t.side) * amount;
    total += signed;
    const key = monthKey(t.date);
    byMonth.set(key, (byMonth.get(key) ?? 0) + signed);
    const year = t.date.getUTCFullYear();
    byYear.set(year, (byYear.get(year) ?? 0) + signed);
    // w = (D - day) / D: a euro paid in on the last day of the month earns nothing that
    // month and weighs nothing, one paid in on the first weighs almost the whole month.
    // The lot carries that day and this is the only place it is read.
    const daysInMonth = new Date(Date.UTC(year, t.date.getUTCMonth() + 1, 0)).getUTCDate();
    const weight = (daysInMonth - t.date.getUTCDate()) / daysInMonth;
    weightedByMonth.set(key, (weightedByMonth.get(key) ?? 0) + signed * weight);
  }
  return { byMonth, weightedByMonth, byYear, total };
}

/**
 * Monthly investment return, Modified Dietz:
 * r[m] = (V[m] - V[m-1] - C[m]) / (V[m-1] + W[m]), where W is the month's flows each
 * weighted by the share of the month it stayed invested. Null if the denominator is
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
 * The monthly returns chained, then annualized over the days the chain spans.
 *
 * Over the days and not over the number of chained returns, which is a count and not a
 * length of time: the last month is the running one, and a dropped month leaves the
 * elapsed time in place while lowering the count.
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
 * The dispersion of the monthly returns on an annual footing. Two conventions the
 * tile carries: the sample deviation (n-1), and a base of twelve months.
 *
 * Over WHOLE months only: the last sampled point is today, so the trailing return
 * covers part of a month and, scaled as a whole one, lowers the spread of a set of
 * long observations. Leaving it out until the month closes is what makes two readings
 * a week apart comparable.
 *
 * Fewer than two whole months is no dispersion to measure and not a portfolio that
 * never moved: a zero reads as perfect stability.
 */
function annualVolatility(months: PerfMonth[], returns: (number | null)[]): number | null {
  const wholeMonthReturns = trailingMonthIsPartial(months) ? returns.slice(0, -1) : returns;
  const volSample = wholeMonthReturns.filter((r): r is number => r !== null);
  return volSample.length >= 2 ? stdev(volSample) * Math.sqrt(12) * 100 : null;
}

/**
 * IRR cashflows over the investment era only, so the rate is not diluted over the
 * pre-investment years. The dated lots and nothing else: an IRR is a rate over time,
 * so a money-in with no date cannot enter it.
 *
 * On a calendar grid and not on the sampled points: the k-th cashflow is discounted by
 * (1+i)^k, so k has to be a number of months elapsed, and a month with no stored point
 * would otherwise shorten the history for every flow after it.
 *
 * That the grid is monthly is a convention the tile carries: every flow is discounted
 * as if paid on its month's last day. The returns above do read the day, because their
 * denominator is a capital and not a discount.
 */
function annualIrr(
  flows: DatedFlows,
  firstContribKey: string | null,
  months: PerfMonth[],
  investedValue: number,
): number | null {
  if (!(flows.total > 0) || !firstContribKey) return null;
  // A book can carry purchases and no stored month end at all, and a grid needs both
  // ends: no last month, no cashflows, no rate.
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

// The first and last month end a year holds, both figures together: a year the months
// carry has all four, which is what spares the lookups below their assertions.
interface YearBounds {
  firstNet: number;
  endNet: number;
  firstInvested: number;
  endInvested: number;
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
      const contributions = contribByYear.get(year) ?? 0;
      // Without the lots there is no way to tell a market gain from money paid in:
      // the whole rise of the invested value would be booked as gain and the
      // household savings column would fall to zero.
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
 * The days a chain of monthly returns actually spans: from the month end its first
 * return is measured from to the month end of its last one.
 *
 * A chained return of index i compares month i to month i-1, so the chain starts at the
 * point BEFORE the first non-null return and ends on the point of the last one. Null
 * months inside carry the index forward (the drawdown does the same), so they stay
 * inside the span: they are time the reader lived through, not time removed.
 *
 * Null when nothing is chained, and null rather than zero: no elapsed time is no rate.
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
  // The two arrays are read side by side, and nothing in the signature says they are the
  // same length: a return with no point against it spans nothing.
  const fromMonth = months[first - 1];
  const toMonth = months[last];
  if (fromMonth === undefined || toMonth === undefined) return null;
  const from = fromMonth.date.getTime();
  const to = toMonth.date.getTime();
  return to > from ? (to - from) / 86_400_000 : null;
}

/**
 * Whether the last chained return covers less than a whole month, which is the running
 * month of a live book: the series is sampled to one point a month and its last point is
 * today, so on any day but the last of the month that trailing return is a stub.
 *
 * Measured on the interval and not on the day of the month, because the sampling only
 * promises the LAST point of each calendar month and a history can be stored on the
 * first: the demonstration book carries month starts for its seeded years, and a point on
 * the 1st closes a whole month of the point on the 1st before it. What the deviation
 * needs to know is whether a month of time elapsed, so that is what is asked.
 *
 * The day of the month is clamped to the length of the following month, or a point on a
 * 31st would call the 28 February after it partial when it is a whole month.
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
  // Start the lower bracket at -90%/month and walk it toward 0 until the NPV is
  // finite: for a long history, (1+i)^k underflows near -100%/month and blows the
  // NPV up to Infinity, which would otherwise abort the solve.
  let lo = -0.9; // -90% monthly (practically -100% annual)
  let hi = 1.0; // 100% monthly, expanded below if needed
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
    // Only the low end of the bracket carries its NPV forward: the sign test above
    // reads fLo alone, so tracking fHi past this point would be dead bookkeeping.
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
 * The whole chain, from a month grid and its flows to the four figures the page prints.
 *
 * One function rather than four exported ones because the four are not independent: the
 * Sharpe divides the TWR by the volatility, and both of those read the same returns, which
 * read the same first-purchase index. Handed out separately they would be four chances to
 * chain them in a different order, which is how a demonstration page and a product start
 * disagreeing about the same book.
 *
 * The Sharpe is computed from the two sides as they are and not as they print: rounding a
 * numerator and dividing it by an unrounded denominator moves the ratio by a visible
 * hundredth on a quiet book.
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
