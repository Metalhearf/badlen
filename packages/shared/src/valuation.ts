import { Decimal } from 'decimal.js';
import type { AssetClass } from './domain.js';

/**
 * A position valued in the base currency (EUR). Accounts, holdings and manual balances
 * are all reduced to this shape before aggregation.
 */
export interface ValuedPosition {
  assetClass: AssetClass;
  valueEur: Decimal.Value;
  /** True for debts (loans, negative crowdlending), which subtract from net worth. */
  liability?: boolean;
}

export interface NetWorth {
  gross: string; // sum of assets only
  liabilities: string; // sum of debts (positive number)
  net: string; // gross - liabilities
}

/**
 * The single rule that decides what counts as an asset, everywhere in the app: not
 * flagged as a debt, and strictly positive. An overdrawn current account owes money; it
 * is not an asset worth minus something, and counting it inside gross assets returns
 * shares like `cash -0.5 %`, which no ring can draw. Net worth is unchanged either way,
 * only the split moves.
 */
export function isAssetPosition(position: {
  valueEur: Decimal.Value;
  liability?: boolean;
}): boolean {
  return !position.liability && new Decimal(position.valueEur).gt(0);
}

export function computeNetWorth(positions: ValuedPosition[]): NetWorth {
  let gross = new Decimal(0);
  let liabilities = new Decimal(0);
  for (const p of positions) {
    const v = new Decimal(p.valueEur);
    if (isAssetPosition(p)) {
      gross = gross.plus(v);
    } else {
      liabilities = liabilities.plus(v.abs());
    }
  }
  return {
    gross: gross.toString(),
    liabilities: liabilities.toString(),
    net: gross.minus(liabilities).toString(),
  };
}

/** One line to allocate: any grouping key (asset class, category, account id). */
export interface AllocationItem {
  key: string;
  valueEur: Decimal.Value;
  liability?: boolean;
}

interface AllocationShare {
  key: string;
  valueEur: string;
  /** Percentage of gross assets. Positive for assets, negative for a red balance. */
  pct: number;
}

export interface AllocationSplit {
  /** The one denominator: gross assets, i.e. the sum of the positive positions. */
  grossAssets: string;
  /** Drawable shares, descending by value. Sum to 100 % unless there is nothing. */
  assets: AllocationShare[];
  /**
   * Non-loan positions in the red, kept out of the ring because a negative arc cannot be
   * drawn, but not dropped: each keeps its amount and its negative share, so an overdraft
   * stays on screen. Loans are absent by design, and the card names the whole gap with
   * net worth once, under the legend.
   */
  overdrawn: AllocationShare[];
}

/**
 * Groups positions over one denominator: gross assets. The only allocation implementation
 * in the codebase, and the owner of "what share of the wealth is this".
 *
 * Callers do not divide. Each share leaves here already answered, in `pct`, and code
 * needing one class out of a published allocation reads it back through `shareOfWealth`,
 * which is what keeps a second denominator from growing elsewhere.
 */
export function splitAllocation(items: AllocationItem[]): AllocationSplit {
  const assets = new Map<string, Decimal>();
  const red = new Map<string, Decimal>();
  let grossAssets = new Decimal(0);

  for (const item of items) {
    const value = new Decimal(item.valueEur);
    if (isAssetPosition(item)) {
      assets.set(item.key, (assets.get(item.key) ?? new Decimal(0)).plus(value));
      grossAssets = grossAssets.plus(value);
    } else if (!item.liability && value.isNegative()) {
      red.set(item.key, (red.get(item.key) ?? new Decimal(0)).plus(value));
    }
  }

  const share = (key: string, value: Decimal): AllocationShare => ({
    key,
    valueEur: value.toString(),
    pct: grossAssets.isZero() ? 0 : value.div(grossAssets).mul(100).toNumber(),
  });

  return {
    grossAssets: grossAssets.toString(),
    assets: [...assets]
      .map(([key, value]) => share(key, value))
      .sort((a, b) => new Decimal(b.valueEur).comparedTo(new Decimal(a.valueEur))),
    overdrawn: [...red]
      .map(([key, value]) => share(key, value))
      .sort((a, b) => new Decimal(a.valueEur).comparedTo(new Decimal(b.valueEur))),
  };
}

/**
 * Shares rounded for display, so the column of them adds up to what it claims. Rounding
 * each share on its own is not the same as rounding the total, and a legend of four
 * shares under a ring that is the whole wealth adds up to a hundred and one tenth as
 * readily as to a hundred.
 *
 * The largest-remainder rule: every share takes the figure below it, and the leftover
 * tenths go to the shares cut by the most, one tenth each, so no figure lands further
 * from the truth than plain rounding would have put it.
 *
 * The target is the rounded sum rather than a flat 100, so a subset of shares adds up to
 * its own total. Left alone on an empty list or a share that is not finite or is
 * negative, a negative share being a balance in the red and no part of the hundred.
 */
export function apportionPercents(pcts: number[], decimals = 1): number[] {
  const unit = 10 ** decimals;
  const plain = () => pcts.map((p) => Math.round(p * unit) / unit);
  if (pcts.length === 0) return [];
  if (!pcts.every((p) => Number.isFinite(p) && p >= 0)) return plain();

  const scaled = pcts.map((p) => p * unit);
  const floors = scaled.map(Math.floor);
  const target = Math.round(scaled.reduce((a, b) => a + b, 0));
  let left = target - floors.reduce((a, b) => a + b, 0);
  if (left < 0 || left > pcts.length) return plain(); // nothing sane to hand out
  // Biggest remainder first; on a tie the bigger share, then the earlier one, so the
  // answer never depends on the order a Map happened to be built in.
  const order = pcts
    .map((_, i) => i)
    .sort((a, b) => {
      const ra = scaled[a]! - floors[a]!;
      const rb = scaled[b]! - floors[b]!;
      if (ra !== rb) return rb - ra;
      if (pcts[a] !== pcts[b]) return pcts[b]! - pcts[a]!;
      return a - b;
    });
  const out = [...floors];
  for (const i of order) {
    if (left <= 0) break;
    out[i] = out[i]! + 1;
    left--;
  }
  return out.map((n) => n / unit);
}

export interface AllocationSlice {
  assetClass: AssetClass;
  valueEur: string;
  /**
   * What share of the wealth this class is, in percent, over the one denominator
   * `splitAllocation` divides by. Read back through `shareOfWealth`, never divided again.
   */
  pct: number;
}

/** Allocation by asset class over gross assets (debts excluded, see splitAllocation). */
export function computeAllocation(positions: ValuedPosition[]): AllocationSlice[] {
  const split = splitAllocation(
    positions.map((p) => ({ key: p.assetClass, valueEur: p.valueEur, liability: p.liability })),
  );
  return split.assets.map((s) => ({
    assetClass: s.key as AssetClass,
    valueEur: s.valueEur,
    pct: s.pct,
  }));
}

/**
 * What share of the wealth one asset class holds: the reading side of `splitAllocation`,
 * where the question is answered once, over the one denominator this app has. Code handed
 * a published allocation asks here, and nothing it holds is a denominator of its own.
 *
 * Dividing a class's euros by a net-worth total is wrong even when two callers agree on
 * which total: `netWorth` adds account amounts already rounded to the cent, the
 * allocation adds holdings, and the two sums differ.
 *
 * A class the book does not hold is 0 %: "none of it" is a share rather than a missing
 * answer.
 */
export function shareOfWealth(
  allocation: readonly Pick<AllocationSlice, 'assetClass' | 'pct'>[],
  assetClass: AssetClass,
): number {
  return allocation.find((slice) => slice.assetClass === assetClass)?.pct ?? 0;
}
