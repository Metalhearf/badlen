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

export function computeNetWorth(positions: ValuedPosition[]): NetWorth {
  let gross = new Decimal(0);
  let liabilities = new Decimal(0);
  for (const p of positions) {
    const v = new Decimal(p.valueEur);
    if (p.liability) {
      liabilities = liabilities.plus(v.abs());
    } else {
      gross = gross.plus(v);
    }
  }
  return {
    gross: gross.toString(),
    liabilities: liabilities.toString(),
    net: gross.minus(liabilities).toString(),
  };
}

export interface AllocationSlice {
  assetClass: AssetClass;
  valueEur: string;
  pct: number;
}

/** Allocation by asset class over gross assets (liabilities excluded). */
export function computeAllocation(positions: ValuedPosition[]): AllocationSlice[] {
  const totals = new Map<AssetClass, Decimal>();
  let gross = new Decimal(0);
  for (const p of positions) {
    if (p.liability) continue;
    const v = new Decimal(p.valueEur);
    totals.set(p.assetClass, (totals.get(p.assetClass) ?? new Decimal(0)).plus(v));
    gross = gross.plus(v);
  }
  const slices: AllocationSlice[] = [];
  for (const [assetClass, value] of totals) {
    slices.push({
      assetClass,
      valueEur: value.toString(),
      pct: gross.isZero() ? 0 : value.div(gross).mul(100).toNumber(),
    });
  }
  return slices.sort((a, b) => new Decimal(b.valueEur).comparedTo(new Decimal(a.valueEur)));
}
