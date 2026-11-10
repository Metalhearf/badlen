import { Decimal } from 'decimal.js';
import { isLiabilityAccount } from '@badlen/shared';
import { startOfUtcDay } from './date-utc';
import { lotAccumulator, lotKey, lotSeries, type LotRow } from './lot-quantity';

/** The five columns a quantity over time needs; the cost is `lotBooks`' question. */
type QuantityLot = Pick<LotRow, 'accountId' | 'assetId' | 'date' | 'side' | 'quantity'>;

// What one account was worth on a past day: the one rule behind the rebuilt history
// (`SnapshotsService.reconstruct`) and any single account's curve, so the two cannot disagree.
//
// - a line with dated lots holds what its lots say that day; one without holds today's
//   quantity, counted apart as an assumption;
// - a line without lots is not drawn before its entry day (or creation day);
// - a line declared worthless is zero from that day, read before any price, since a dead
//   security's quotes stop and would otherwise be held flat;
// - a line no stored price reaches weighs zero and is counted as unpriced;
// - a stated balance is the last one at or before the day, negative for a debt.

/** One held line. Decimals arrive as Prisma gives them. */
export interface HistoryHolding {
  accountId: string;
  assetId: string;
  quantity: { toString(): string };
  entryDate: Date | null;
  createdAt: Date;
  worthlessAt: Date | null;
}

/** One stated balance; `accountType` says whether it is a debt. */
export interface HistoryBalance {
  accountId: string;
  accountType: string;
  date: Date;
  balance: { toString(): string };
}

/** One stored quote. Rows must be ascending by date. */
export interface HistoryPrice {
  assetId: string;
  date: Date;
  price: { toString(): string };
}

/** One contribution to a day's value, handed back unsummed so each caller aggregates its own way. */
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
  /** Which securities those were: the names say what a reader could do about it. */
  unpricedAssets: string[];
  /** Oldest quote day the figure rests on, in ms, or null when it rests on none. */
  oldestPriceUsed: number | null;
}

/** assetId -> ascending [time, price], read once and shared by every valuer over the same quotes. */
export type PriceSeries = Map<string, Array<[number, Decimal]>>;

export function priceSeriesOf(prices: HistoryPrice[]): PriceSeries {
  const series: PriceSeries = new Map();
  for (const p of prices) {
    const pts = series.get(p.assetId) ?? [];
    pts.push([p.date.getTime(), new Decimal(p.price.toString())]);
    series.set(p.assetId, pts);
  }
  return series;
}

/**
 * A valuer over one ascending walk of days. Stateful so each series is read once, left to
 * right, keeping the walk linear: days must never go backwards, and one valuer serves one walk.
 */
export function historyValuer(input: {
  holdings: HistoryHolding[];
  balances: HistoryBalance[];
  prices: PriceSeries;
  /** The dated lots of the lines above, ascending by date. */
  lots: QuantityLot[];
}): (t: number) => DayValuation {
  const { holdings, balances, prices: priceSeries, lots } = input;

  // accountId -> ascending [time, balance], a debt negative.
  const balanceSeries = new Map<string, Array<[number, Decimal]>>();
  for (const b of balances) {
    const pts = balanceSeries.get(b.accountId) ?? [];
    const bal = new Decimal(b.balance.toString());
    pts.push([b.date.getTime(), isLiabilityAccount(b.accountType) ? bal.abs().neg() : bal]);
    balanceSeries.set(b.accountId, pts);
  }

  const tradeSeries = lotSeries(lots);
  const holdingStart = holdings.map((h) => startOfUtcDay(h.entryDate ?? h.createdAt).getTime());
  const holdingEnd = holdings.map((h) =>
    h.worthlessAt ? startOfUtcDay(h.worthlessAt).getTime() : null,
  );
  // Read once rather than once a day.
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
 * The last [time, value] at or before each non-decreasing `t`, in one pass. The day comes back
 * too: a rebuilt point records how old its prices are.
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
