import { Decimal } from 'decimal.js';

/**
 * How many units of a security a line is held in, when two figures answer that question.
 *
 * A reader states a quantity when they add a line, and they record dated lots when they
 * want the history of that line back. The two are independent, so the moment both exist
 * they can disagree, and the same security then carries two quantities on the same
 * screen. The rule is that the lots decide:
 *
 * - a line carrying no lot is held in the quantity that was stated, so nobody who never
 *   wanted to type a lot has to type one, and nothing changes for them;
 * - a line carrying at least one is held in the signed sum of them, and the stated
 *   quantity stops being read;
 * - nothing here writes to the stated quantity, so deleting the last lot hands the line
 *   back to it, exactly as it was typed. That is the direction of the rule everyone
 *   forgets, and it is free precisely because the stated column is never overwritten.
 *
 * A sum is never answered negative. A file restored with more sells than buys on one line
 * would otherwise give it a negative quantity, and a negative quantity is a negative value
 * in every total that reads it; the write path refuses such a lot, and this is the same
 * promise made where a restore cannot be asked for one. Zero is a real answer and not a
 * missing one: the lots say the line was sold out.
 */

/**
 * The line a lot belongs to: one account and one security.
 *
 * Not the security alone. The same ETF held on a PEA and on a securities account is two
 * lines with two lot histories, and a sum keyed on the asset would credit each of them
 * with the other's lots and double the quantity on both.
 */
export const lotKey = (accountId: string, assetId: string): string => `${accountId} ${assetId}`;

/** A lot as the functions below read it: which line, which day, which way, how much. */
export interface LotRow {
  accountId: string;
  /** Null on a lot that never resolved to a security, which a restored file can carry. */
  assetId: string | null;
  date: Date;
  side: string; // buy|sell
  quantity: { toString(): string };
}

/**
 * The signed lots of each line, in the order they were given: `+quantity` for a buy,
 * `-quantity` for a sell, keyed by line.
 *
 * The caller reads its rows `orderBy: { date: 'asc' }`, and the series inherits that
 * order because the walk below depends on it. A line absent from the map carries no lot
 * at all, which is the state where the stated quantity stands; an entry summing to zero
 * means the lots say nothing is held, a different fact entirely.
 */
export function lotSeries(lots: LotRow[]): Map<string, Array<[number, Decimal]>> {
  const out = new Map<string, Array<[number, Decimal]>>();
  for (const lot of lots) {
    // A lot naming no security is on no line: it cannot be added to a quantity, and
    // skipping it here is what keeps it out of some other line's.
    if (!lot.assetId) continue;
    const key = lotKey(lot.accountId, lot.assetId);
    const arr = out.get(key) ?? [];
    const q = new Decimal(lot.quantity.toString());
    arr.push([lot.date.getTime(), lot.side === 'sell' ? q.neg() : q]);
    out.set(key, arr);
  }
  return out;
}

/** What each line's lots add up to today: the quantity they say it is held in. */
export function lotTotals(series: Map<string, Array<[number, Decimal]>>): Map<string, Decimal> {
  const out = new Map<string, Decimal>();
  for (const [key, points] of series) {
    out.set(
      key,
      points.reduce((acc, [, q]) => acc.plus(q), new Decimal(0)),
    );
  }
  return out;
}

/** What a held line is worth counting, and which of the two answers it is. */
export interface HeldQuantity {
  quantity: Decimal;
  /** True when the lots answered, so the screen can say the figure is no longer typed. */
  fromLots: boolean;
}

/** The quantity of one line: its lots when it carries any, the stated one otherwise. */
export function heldQuantity(
  holding: { accountId: string; assetId: string; quantity: { toString(): string } },
  totals: Map<string, Decimal>,
): HeldQuantity {
  const sum = totals.get(lotKey(holding.accountId, holding.assetId));
  if (sum === undefined) {
    return { quantity: new Decimal(holding.quantity.toString()), fromLots: false };
  }
  return { quantity: sum.isNegative() ? new Decimal(0) : sum, fromLots: true };
}

/**
 * One line's quantity as the dates advance: the lots up to `t`, added as they are passed.
 *
 * The position in the series only moves forward, so a walk over D dates costs one pass
 * over the lots instead of one scan per date. It must be called with non-decreasing `t`,
 * which is what every caller does.
 *
 * The running sum is kept exactly, and only the answer is floored at zero: a line that a
 * bad restore oversold at some date reads as held in nothing that day rather than in a
 * negative quantity, and a later buy still brings it back to the right figure.
 */
export function lotAccumulator(series: Array<[number, Decimal]>): (t: number) => Decimal {
  let i = 0;
  let sum = new Decimal(0);
  return (t: number) => {
    while (i < series.length && series[i]![0] <= t) sum = sum.plus(series[i++]![1]);
    return sum.isNegative() ? new Decimal(0) : sum;
  };
}
