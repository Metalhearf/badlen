import { Decimal } from 'decimal.js';
import { isLiabilityAccount } from '@badlen/shared';
import { startOfUtcDay } from './date-utc';
import { lotAccumulator, lotKey, lotSeries, type LotRow } from './lot-quantity';

/**
 * A lot as this walk reads it: the five columns a quantity over time needs, which is what
 * both callers select. The amount a lot cost is another question, answered by `lotBooks`
 * off the same table, and asking for it here would make every caller read a column no
 * quantity depends on.
 */
type QuantityLot = Pick<LotRow, 'accountId' | 'assetId' | 'date' | 'side' | 'quantity'>;

/**
 * What one account was worth on a past day, and the four things that answer says about
 * itself.
 *
 * The rule the rebuilt net-worth history is made of, lifted out of the walk that writes it
 * (`SnapshotsService.reconstruct`) so a second reader can ask the same question of one
 * account without asking it a second way. The stored history breaks a day down by category
 * and by nothing finer, so a screen wanting one account's curve has to value it, and a
 * second set of rules is how two curves of one holding come to disagree.
 *
 * Every judgement below is that walk's:
 *
 * - a line carrying dated lots is held in the quantity its lots say it was held in that
 *   day; one carrying none is valued at the quantity held today, which is an assumption
 *   and counted apart as one;
 * - a line without lots is not drawn before the day the reader says it entered the
 *   portfolio, or the day it was created when they say nothing: before that day it was
 *   not there, and drawing it is invention rather than approximation;
 * - a line declared worthless is worth zero from the stated day on, read before any
 *   price, because the stored quotes of a dead security stop on its last trading day and
 *   would otherwise be held flat forever;
 * - a line held that day whose stored prices do not reach that far weighs zero and is
 *   counted as unpriced, exactly as an unpriceable line weighs zero in a live valuation;
 * - a stated balance is the last one at or before the day, and a debt's is negative.
 */

/** One held line, as this walk reads it. Decimals arrive as Prisma gives them. */
export interface HistoryHolding {
  accountId: string;
  assetId: string;
  quantity: { toString(): string };
  entryDate: Date | null;
  createdAt: Date;
  worthlessAt: Date | null;
}

/** One stated balance. `accountType` is read for one thing: whether it is a debt. */
export interface HistoryBalance {
  accountId: string;
  accountType: string;
  date: Date;
  balance: { toString(): string };
}

/** One stored quote. Rows must be ascending by date, as every caller reads them. */
export interface HistoryPrice {
  assetId: string;
  date: Date;
  price: { toString(): string };
}

/**
 * One contribution to a day's value, and the account it belongs to.
 *
 * The parts are handed back rather than summed, so each caller aggregates them the way
 * its own answer needs: the net-worth walk adds them up by category and splits assets
 * from debts by the sign of each part, one account's curve adds up its own.
 */
interface ValuedPart {
  accountId: string;
  value: Decimal;
}

/** One day valued, and what that figure rests on. */
export interface DayValuation {
  parts: ValuedPart[];
  /** Lines valued at today's quantity for want of a dated lot. */
  assumedQuantities: number;
  /** Lines valued at the quantity their lots say was held. */
  datedQuantities: number;
  /** Lines held that day that no stored price reaches: they weigh zero here. */
  unpricedHoldings: number;
  /**
   * Which securities those were. The count says a point is understated; only the
   * names say what a reader could do about it, and a backfill that reached nothing
   * answers with an empty list of outages either way.
   */
  unpricedAssets: string[];
  /** Oldest quote day the figure rests on, in ms, or null when it rests on none. */
  oldestPriceUsed: number | null;
}

/**
 * A valuer over one ascending walk of days.
 *
 * Stateful on purpose, and the reason is cost: each price and balance series is read once
 * from left to right as the days advance, so a walk over D days costs one pass per series
 * instead of one scan per day. That is what took the rebuilt history from quadratic to
 * linear, and it holds only while the days handed in never go backwards. One valuer per
 * walk; a second walk wants a second valuer.
 */
export function historyValuer(input: {
  holdings: HistoryHolding[];
  balances: HistoryBalance[];
  prices: HistoryPrice[];
  /** The dated lots of the lines above, ascending by date. */
  lots: QuantityLot[];
}): (t: number) => DayValuation {
  const { holdings, balances, prices, lots } = input;

  // assetId -> ascending [time, price]. Keyed by security, because a quote is a
  // property of the security and not of the line holding it.
  const priceSeries = new Map<string, Array<[number, Decimal]>>();
  for (const p of prices) {
    const pts = priceSeries.get(p.assetId) ?? [];
    pts.push([p.date.getTime(), new Decimal(p.price.toString())]);
    priceSeries.set(p.assetId, pts);
  }
  // accountId -> ascending [time, balance]. A loan's balance is a debt, stored negative
  // here so it subtracts wherever the parts are added up.
  const balanceSeries = new Map<string, Array<[number, Decimal]>>();
  for (const b of balances) {
    const pts = balanceSeries.get(b.accountId) ?? [];
    const bal = new Decimal(b.balance.toString());
    pts.push([b.date.getTime(), isLiabilityAccount(b.accountType) ? bal.abs().neg() : bal]);
    balanceSeries.set(b.accountId, pts);
  }

  const tradeSeries = lotSeries(lots);
  // Where a line with no dated lot is allowed to begin and to end.
  const holdingStart = holdings.map((h) => startOfUtcDay(h.entryDate ?? h.createdAt).getTime());
  const holdingEnd = holdings.map((h) =>
    h.worthlessAt ? startOfUtcDay(h.worthlessAt).getTime() : null,
  );
  // Read once rather than once a day: a walk meets every line on every day.
  const holdingKey = holdings.map((h) => lotKey(h.accountId, h.assetId));
  const statedQty = holdings.map((h) => new Decimal(h.quantity.toString()));
  const statedHeld = statedQty.map((q) => q.gt(0));

  const priceWalker = new Map<string, Walk>();
  const balanceWalker = new Map<string, Walk>();
  const qtyWalker = new Map<string, (t: number) => Decimal>();
  const priceAt = (assetId: string, pts: Array<[number, Decimal]>, t: number) => {
    let w = priceWalker.get(assetId);
    if (!w) priceWalker.set(assetId, (w = walker(pts)));
    return w(t);
  };
  const balanceAt = (accountId: string, pts: Array<[number, Decimal]>, t: number) => {
    let w = balanceWalker.get(accountId);
    if (!w) balanceWalker.set(accountId, (w = walker(pts)));
    return w(t)?.[1] ?? null;
  };
  const qtyAt = (key: string, t: number): Decimal => {
    let w = qtyWalker.get(key);
    if (!w) qtyWalker.set(key, (w = lotAccumulator(tradeSeries.get(key) ?? [])));
    return w(t);
  };

  return (t: number): DayValuation => {
    const parts: ValuedPart[] = [];
    let assumedQuantities = 0;
    let datedQuantities = 0;
    let unpricedHoldings = 0;
    const unpricedAssets = new Set<string>();
    let oldestPriceUsed: number | null = null;

    for (const [i, h] of holdings.entries()) {
      const pts = priceSeries.get(h.assetId);
      const key = holdingKey[i]!;
      const dated = tradeSeries.has(key);
      if (!dated && t < holdingStart[i]!) continue;
      const end = holdingEnd[i]!;
      if (end !== null && t >= end) continue;
      if (!dated && !statedHeld[i]) continue;
      const qty = dated ? qtyAt(key, t) : statedQty[i]!;
      if (dated && !qty.gt(0)) continue;
      const known = pts ? priceAt(h.assetId, pts, t) : null;
      if (!pts || !known) {
        unpricedHoldings++;
        unpricedAssets.add(h.assetId);
        continue;
      }
      const [priceTime, price] = known;
      if (oldestPriceUsed === null || priceTime < oldestPriceUsed) oldestPriceUsed = priceTime;
      parts.push({ accountId: h.accountId, value: qty.mul(price) });
      if (dated) datedQuantities++;
      else assumedQuantities++;
    }

    for (const [accountId, pts] of balanceSeries) {
      const bal = balanceAt(accountId, pts, t);
      if (bal) parts.push({ accountId, value: bal });
    }

    return {
      parts,
      assumedQuantities,
      datedQuantities,
      unpricedHoldings,
      unpricedAssets: [...unpricedAssets],
      oldestPriceUsed,
    };
  };
}

/**
 * Reads one ascending [time, value] series as the days advance, and answers the last pair
 * at or before each. The position only moves forward, so the whole walk costs one pass
 * over the series. It must be called with non-decreasing `t`.
 *
 * The day comes back with the value, and not only the value: a rebuilt point records how
 * old the prices behind it are, and that is the oldest of the days answered here.
 */
type Walk = (t: number) => [number, Decimal] | null;

function walker(series: Array<[number, Decimal]>): Walk {
  let i = 0;
  let current: [number, Decimal] | null = null;
  return (t: number) => {
    while (i < series.length && series[i]![0] <= t) current = series[i++]!;
    return current;
  };
}
