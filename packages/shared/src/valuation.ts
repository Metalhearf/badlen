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
 * Counting it inside gross assets is what divorces three totals on the
 * dashboard: with a checking account at -1200, `gross` reads 238 800, the ring
 * draws 240 000 and the allocation returns `real_estate 100.5 %` next to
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
 * The only allocation implementation in the codebase, and the owner of the question
 * "quelle part du patrimoine cette somme représente". The API calls it to build the
 * allocation it serves (by asset class); the dashboard card calls it to draw the ring by
 * account, by category or by asset class. Same denominator, same treatment of negatives,
 * whichever projection is displayed.
 *
 * Callers do not divide. Each share leaves here already answered, in `pct`, and the code
 * that needs one class out of a published allocation reads it back through
 * `shareOfWealth` -- which is what keeps a second denominator from growing somewhere
 * else, as `netWorth` twice did.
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
 * Shares rounded for display, so the column of them adds up to what it claims.
 *
 * `splitAllocation` divides exactly and leaves the rounding to whoever shows the
 * figures, which is right: a share is stored at full precision and rounded once, at
 * the last moment. But rounding each one on its own is not the same as rounding the
 * total, and a legend of four shares is a column a reader can add. Rounded one by one,
 * that legend adds up to a hundred and one tenth as readily as to a hundred, under a
 * ring that is the whole of the wealth by construction. Four shares at one decimal is
 * enough for that: each is off by up to half a tenth, and the errors do not cancel.
 *
 * The largest-remainder rule (Hamilton's, the one an assembly apportions seats by):
 * every share takes the figure below it, and the tenths left over go to the shares
 * that were cut by the most. Exactly one share moves per leftover tenth, and it moves
 * by one tenth, so no figure is ever further from the truth than the plain rounding
 * would have put it; what changes is which side of it they land on.
 *
 * The target is the rounded sum rather than a flat 100, so a subset of shares (a ring
 * filtered to one category, a tail folded into one arc) adds up to its own total and
 * not to a hundred it is not.
 *
 * Left alone when it cannot help: an empty list, a share that is not a finite number,
 * or a negative one. A negative share is a balance in the red, which is not part of
 * the hundred and must not be given a tenth of it.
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

/** What the archived accounts of a set contribute to a total that includes them. */
export interface ArchivedShare {
  /** How many archived accounts the total rests on. Always at least one. */
  count: number;
  /** Their signed contribution, which is what a net figure owes them. */
  net: string;
}

/**
 * The part of a total that no visible row accounts for.
 *
 * Archiving an account does not destroy its value: every total in the product
 * keeps summing it, which is the right answer, because a net worth that drops the
 * day an account is archived is not what archiving means. What this answers is the
 * silence around it, since the accounts list hides those rows by default: the
 * reader adds up what is on screen, misses, and without this has nothing to tell
 * them why.
 *
 * Signed, and one figure rather than two: the accounts table it is shown on states
 * a signed total.
 *
 * Returns null when nothing is archived, so the sentence built from this exists
 * only when it has something to say.
 */
export function archivedShare(
  accounts: { archived: boolean; valueEur: Decimal.Value }[],
): ArchivedShare | null {
  let count = 0;
  let net = new Decimal(0);
  for (const account of accounts) {
    if (!account.archived) continue;
    count++;
    net = net.plus(new Decimal(account.valueEur));
  }
  if (count === 0) return null;
  return { count, net: net.toString() };
}

export interface AllocationSlice {
  assetClass: AssetClass;
  valueEur: string;
  /**
   * What share of the wealth this class is, in percent, over the one denominator
   * `splitAllocation` divides by. The app's answer to "quelle part du patrimoine",
   * published here and read back through `shareOfWealth` -- never divided a second time.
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
 * What share of the wealth one asset class holds: the reading side of `splitAllocation`.
 *
 * `splitAllocation` is where "quelle part du patrimoine" is answered, once, over the one
 * denominator this app has. Code that is handed the allocation it published and needs one
 * class out of it asks here, and nothing it holds is a denominator.
 *
 * Three callers used to answer the question themselves instead, and none of them could:
 * `/profile` and one rule of `/recommendations` divided the class's euros by
 * `netWorth.gross`, a second rule of that same file by `netWorth.net`. On a book with
 * 400 000 EUR of assets, 180 000 of debt and 20 000 in cash, the ring on `/patrimoine`
 * drew liquidities at 5,0 % while the card on `/conseils` wrote 9,1 % of the same euros,
 * in the same second, to the same reader -- and the "Part de liquidités élevée" warning
 * reads a threshold off that figure, so it fired on a book the ring showed at 8 %. Even
 * the agreeing pair was wrong: `netWorth` adds account amounts already rounded to the
 * cent, the allocation adds holdings, and dividing the second by the first is the very
 * mismatch `ValuationService` names above its own net-worth sum (396 850,34 against
 * 396 850,35 on the demonstration account).
 *
 * A class the book does not hold is 0 %: the allocation carries a slice only for what is
 * there, and "none of it" is a share rather than a missing answer.
 */
export function shareOfWealth(
  allocation: readonly Pick<AllocationSlice, 'assetClass' | 'pct'>[],
  assetClass: AssetClass,
): number {
  return allocation.find((slice) => slice.assetClass === assetClass)?.pct ?? 0;
}
