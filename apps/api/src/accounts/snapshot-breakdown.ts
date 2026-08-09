import { Decimal } from 'decimal.js';

/**
 * Reading back what a stored net-worth point is made of, category by category.
 *
 * `SnapshotsService` writes `breakdown.byCat` into every point it takes: one signed
 * decimal string per account category, the sum of the accounts filed under it that
 * day. Two screens now decompose the wealth from it — the allocation drift of
 * /evolution, in percentages, and the stacked wealth curve of the dashboard, in
 * euros — and they have to answer the same question the same way. Which categories
 * exist, which of their values are assets, and which categories a given history ever
 * held one under: those three answers live here, once, so a band the drift draws and
 * a band the curve draws can never come from two different readings of one point.
 */

/**
 * The categories a point can hold assets under, in the order a chart stacks and
 * lists them: the two cash categories first, then what is invested, then the rest.
 *
 * Every asset category of `ACCOUNT_CATEGORY` is here, `autre` included, and that is
 * the point of the list rather than an accident of its order. A stacked chart in
 * euros claims its bands add up to the gross wealth, so a category left out is not
 * a missing band, it is a total that no longer matches the figure above it.
 * `snapshot-breakdown.test.ts` refuses the next category added to the domain that
 * does not join this list.
 */
export const WEALTH_CATEGORIES = [
  'courant',
  'livret',
  'investissement',
  'crypto',
  'crowdlending',
  'immobilier',
  'objets',
  'autre',
] as const;

export type WealthCategory = (typeof WEALTH_CATEGORIES)[number];

/**
 * One point's `byCat`, as it was written: signed, so a category that is nothing but
 * debt reads negative. Values that are not numbers at all are dropped rather than
 * turned into zero, because a zero is a category worth nothing and a missing value
 * is a category we know nothing about.
 */
export function readByCat(breakdown: unknown): Partial<Record<WealthCategory, Decimal>> {
  const out: Partial<Record<WealthCategory, Decimal>> = {};
  if (!breakdown || typeof breakdown !== 'object') return out;
  const byCat = (breakdown as { byCat?: unknown }).byCat;
  if (!byCat || typeof byCat !== 'object') return out;
  for (const key of WEALTH_CATEGORIES) {
    const raw = (byCat as Record<string, unknown>)[key];
    if (raw === undefined || raw === null) continue;
    let value: Decimal;
    try {
      value = new Decimal(typeof raw === 'string' ? raw : String(raw));
    } catch {
      continue;
    }
    if (!value.isFinite()) continue;
    out[key] = value;
  }
  return out;
}

/**
 * The asset side of one point: the same map with the negative categories dropped.
 *
 * A category in the red is a debt, and a debt is not a band. It is neither part of
 * the gross wealth a stack adds up to nor part of the denominator a share is taken
 * of; the wealth curve names it as the gap between the top of the stack and the net
 * line, which is the one place it can be read without pretending to be an asset.
 */
export function assetsByCat(breakdown: unknown): Partial<Record<WealthCategory, Decimal>> {
  const out: Partial<Record<WealthCategory, Decimal>> = {};
  for (const [key, value] of Object.entries(readByCat(breakdown))) {
    if (value.isPositive() && !value.isZero()) out[key as WealthCategory] = value;
  }
  return out;
}

/**
 * Which categories ever hold an asset across a whole history, in display order.
 *
 * A category that never carries anything but a zero (or only ever sits in the red)
 * would be advertised in a legend for a band nobody can see, so it is not offered.
 */
export function categoriesHoldingAssets(breakdowns: unknown[]): WealthCategory[] {
  const seen = new Set<WealthCategory>();
  for (const breakdown of breakdowns) {
    for (const key of Object.keys(assetsByCat(breakdown))) seen.add(key as WealthCategory);
  }
  return WEALTH_CATEGORIES.filter((key) => seen.has(key));
}
