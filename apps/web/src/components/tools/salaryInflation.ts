/**
 * A salary read against the price index: the whole arithmetic of the simulator, with no
 * React in it.
 *
 * It is its own module rather than a block inside `SalaryInflation.tsx` because what it
 * answers is a number, and a number is worth pinning in a test that does not render a
 * chart to read it. The component below it does the words and the colours.
 *
 * ## One definition of the index, and nothing composed
 *
 * Everything here is a ratio of two published index values. Nothing compounds a monthly
 * rate: Insee publishes those rounded to one decimal, and composing eighty-five of them
 * accumulates eighty-five roundings -- up to 0.46 % away from the index read once, which
 * on a 2,000 EUR salary moves the raise it asks for by ten euros. The index is served by
 * the same request, so the accuracy is free; it is also auditable, a reader checking two
 * numbers rather than eighty-five, and stable, a revised month moving one point instead
 * of every month after it.
 */
import { PRICE_INDEX } from './priceIndex';

/** Months elapsed since January 1996, which is where the series starts. */
function monthNumber(month: string): number {
  const [year, m] = month.split('-').map(Number);
  return (year ?? 0) * 12 + ((m ?? 1) - 1);
}

const FIRST = monthNumber(PRICE_INDEX.firstMonth);

/** `YYYY-MM` from a count of months since January 1996. */
function monthAt(offset: number): string {
  const n = FIRST + offset;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
}

/** The index at a month, or `null` outside the published series. No extrapolation. */
export function priceAt(month: string): number | null {
  return PRICE_INDEX.values[monthNumber(month) - FIRST] ?? null;
}

/** Whether a month is one the series covers, which is the one question the fields ask. */
function isPublished(month: string): boolean {
  return priceAt(month) !== null;
}

/** One salary, and the month it started being paid. */
export interface SalaryLine {
  month: string;
  amount: number;
}

/** One month of the chart: what was earned, and what the first salary is worth by then. */
interface SalaryChartPoint {
  month: string;
  nominal: number;
  /** `null` past the last published month: the index is not extrapolated, ever. */
  indexed: number | null;
  /** The band above the indexed line, drawn in the positive ink. */
  gain: [number, number] | null;
  /** The band below it, drawn in the negative ink. */
  loss: [number, number] | null;
}

export interface SalaryAgainstPrices {
  /** The month the arithmetic stops at: the last one Insee has published. */
  until: string;
  /** The first month of the reader's history, and what was earned then. */
  from: string;
  fromAmount: number;
  /** The salary in force at `until`. */
  currentAmount: number;
  /** The month of the last raise or cut, `null` when the salary never changed. */
  lastChange: string | null;
  /** What the salary did, in per cent: what a payslip would show. */
  nominalChangePct: number;
  /** What it did once prices are taken out. The headline figure. */
  realChangePct: number;
  /** Prices since `from`, in per cent. */
  pricesChangePct: number;
  /** What `fromAmount` would have to be at `until` to buy the same things. */
  indexedFromAmount: number;
  /** The current salary expressed in the euros of `from`, for the hover. */
  deflatedCurrent: number;
  /** The raise that would restore the purchasing power of `catchUpFrom`, and its result. */
  catchUpFrom: string;
  catchUpPct: number;
  catchUpAmount: number;
  /** History months past the published series: drawn, named, and left out of the figures. */
  pending: string[];
  series: SalaryChartPoint[];
}

/**
 * The reader's salary history, read against the index.
 *
 * `null` when there is nothing to say yet: no line carries both a month the series covers
 * and an amount. That is what the screen shows before the first line is filled in, and it
 * is a state rather than an error.
 */
export function salaryAgainstPrices(lines: SalaryLine[]): SalaryAgainstPrices | null {
  const sorted = [...lines]
    .filter((l) => l.amount > 0 && /^\d{4}-\d{2}$/.test(l.month))
    .sort((a, b) => a.month.localeCompare(b.month));
  const counted = sorted.filter((l) => isPublished(l.month));
  const pending = sorted.filter((l) => !isPublished(l.month)).map((l) => l.month);
  const first = counted[0];
  if (!first) return null;

  const until = PRICE_INDEX.lastMonth;
  const current = counted[counted.length - 1]!;
  const priceFrom = priceAt(first.month)!;
  const priceUntil = priceAt(until)!;
  const priceRatio = priceUntil / priceFrom;

  const lastChange = counted.length > 1 ? current.month : null;
  // Prices that fell since the last change leave nothing to catch up to it; the first month still may.
  const catchUpFrom =
    lastChange !== null && priceUntil > priceAt(lastChange)! ? lastChange : first.month;
  const catchUpRatio = priceUntil / priceAt(catchUpFrom)!;

  // The chart runs to the last published month, or further when a change was typed in the
  // weeks the index has not caught up with: that step is drawn, and the indexed line
  // simply stops where the published series does.
  const lastDrawn = [until, ...pending].reduce((a, b) => (a.localeCompare(b) >= 0 ? a : b));
  const series: SalaryChartPoint[] = [];
  for (let m = monthNumber(first.month); m <= monthNumber(lastDrawn); m += 1) {
    const month = monthAt(m - FIRST);
    const inForce = sorted.filter((l) => l.month.localeCompare(month) <= 0).pop()!;
    const price = priceAt(month);
    const indexed = price === null ? null : (first.amount * price) / priceFrom;
    series.push({
      month,
      nominal: inForce.amount,
      indexed,
      gain: indexed === null ? null : [indexed, Math.max(indexed, inForce.amount)],
      loss: indexed === null ? null : [Math.min(indexed, inForce.amount), indexed],
    });
  }

  const indexedFromAmount = first.amount * priceRatio;
  return {
    until,
    from: first.month,
    fromAmount: first.amount,
    currentAmount: current.amount,
    lastChange,
    nominalChangePct: (current.amount / first.amount - 1) * 100,
    realChangePct: (current.amount / indexedFromAmount - 1) * 100,
    pricesChangePct: (priceRatio - 1) * 100,
    indexedFromAmount,
    deflatedCurrent: current.amount / priceRatio,
    catchUpFrom,
    catchUpPct: (catchUpRatio - 1) * 100,
    catchUpAmount: current.amount * catchUpRatio,
    pending,
    series,
  };
}
