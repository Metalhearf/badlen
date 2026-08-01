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
 * The single rule that decides what counts as an asset, everywhere in the app.
 *
 * A position is an asset when it is not flagged as a debt AND holds a strictly
 * positive value. An account in the red owes money whatever its type: an
 * overdrawn current account is a debt, not an asset worth minus something.
 *
 * Counting it inside gross assets is what used to divorce three totals on the
 * dashboard: with a checking account at -1200, `gross` read 238 800, the ring
 * drew 240 000 and the allocation returned `real_estate 100.5 %` next to
 * `cash -0.5 %`, a share no ring can draw. Net worth is unchanged by this rule
 * (the euro is subtracted either way), only the split moves.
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

export interface AllocationShare {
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
   * Non-loan positions in the red, kept out of the ring (a negative arc cannot be
   * drawn) but not dropped: each keeps its real negative amount and its negative
   * share of gross assets, so an overdraft stays on screen instead of vanishing.
   * Loans are absent by design: they never were part of the ring, and the card
   * names the whole gap with net worth once, under the legend.
   */
  overdrawn: AllocationShare[];
}

/**
 * Groups positions over one denominator: gross assets.
 *
 * The only allocation implementation in the codebase. The API calls it to build
 * the allocation it serves (by asset class); the dashboard card calls it to draw
 * the ring by account, by category or by asset class. Same denominator, same
 * treatment of negatives, whichever projection is displayed.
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

/** What the archived accounts of a set contribute to a total that includes them. */
export interface ArchivedShare {
  /** How many archived accounts the total rests on. Always at least one. */
  count: number;
  /** Their signed contribution, which is what a net figure owes them. */
  net: string;
  /**
   * Their contribution to gross assets: the positive ones only, by the same rule
   * `isAssetPosition` holds everywhere else. An archived loan weighs on the net
   * figure and on nothing else, so naming its amount under a gross figure would
   * describe a share that number does not contain.
   */
  gross: string;
}

/**
 * The part of a total that no visible row accounts for.
 *
 * Archiving an account does not destroy its value: every total in the product
 * keeps summing it, which is the right answer, because a net worth that drops the
 * day an account is archived is not what archiving means. What was wrong is the
 * silence around it, since the accounts list hides those rows by default and the
 * dashboard shows no rows at all: the reader adds up what is on screen, misses,
 * and has nothing to tell them why.
 *
 * Returns null when nothing is archived, so the sentence built from this exists
 * only when it has something to say.
 */
export function archivedShare(
  accounts: { archived: boolean; valueEur: Decimal.Value }[],
): ArchivedShare | null {
  let count = 0;
  let net = new Decimal(0);
  let gross = new Decimal(0);
  for (const account of accounts) {
    if (!account.archived) continue;
    count++;
    const value = new Decimal(account.valueEur);
    net = net.plus(value);
    if (value.gt(0)) gross = gross.plus(value);
  }
  if (count === 0) return null;
  return { count, net: net.toString(), gross: gross.toString() };
}

export interface AllocationSlice {
  assetClass: AssetClass;
  valueEur: string;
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
