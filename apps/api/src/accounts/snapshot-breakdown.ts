import { Decimal } from 'decimal.js';

/**
 * Reading back `breakdown.byCat`, one signed decimal string per account category, from a
 * stored net-worth point. The allocation drift of /evolution and the stacked wealth curve
 * of the dashboard both read it here, so their bands cannot disagree.
 */

/**
 * The categories a point can hold assets under, in `compareCategories` order, the one
 * every other surface uses. Every asset category of `STORED_CATEGORIES` is here, `autre`
 * included: a stack in euros must add up to the gross wealth above it.
 * `snapshot-breakdown.test.ts` refuses a new category left out or out of order.
 */
export const WEALTH_CATEGORIES = [
  'courant',
  'livret',
  'investissement',
  'immobilier',
  'crypto',
  'crowdlending',
  'objets',
  'autre',
] as const;

export type WealthCategory = (typeof WEALTH_CATEGORIES)[number];

/**
 * One point's `byCat`, as it was written: signed, so a category that is nothing but debt
 * reads negative. Non-numbers are dropped, not zeroed: zero means worth nothing, missing
 * means unknown.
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
 * The asset side of one point: negative categories dropped. A debt is not a band; the
 * wealth curve shows it as the gap between the stack and the net line.
 */
export function assetsByCat(breakdown: unknown): Partial<Record<WealthCategory, Decimal>> {
  const out: Partial<Record<WealthCategory, Decimal>> = {};
  for (const [key, value] of Object.entries(readByCat(breakdown))) {
    if (value.isPositive() && !value.isZero()) out[key as WealthCategory] = value;
  }
  return out;
}

/**
 * Which categories ever hold an asset across a whole history, in display order, so a
 * legend never offers a band nobody can see.
 */
export function categoriesHoldingAssets(breakdowns: unknown[]): WealthCategory[] {
  const seen = new Set<WealthCategory>();
  for (const breakdown of breakdowns) {
    for (const key of Object.keys(assetsByCat(breakdown))) seen.add(key as WealthCategory);
  }
  return WEALTH_CATEGORIES.filter((key) => seen.has(key));
}

/**
 * What a set of categories was worth on one stored point: `net` the signed sum, `gross`
 * the positive part, as the whole-portfolio columns do.
 *
 * Read straight off the stored map, not through `readByCat`: `passif` may be asked for
 * and is deliberately not a `WEALTH_CATEGORIES` member. A key the point never held is
 * zero, so "crypto before the first coin" is flat rather than a hole.
 */
export function sumOfCategories(
  breakdown: unknown,
  categories: readonly string[],
): { gross: Decimal; net: Decimal } {
  let gross = new Decimal(0);
  let net = new Decimal(0);
  const byCat =
    breakdown && typeof breakdown === 'object'
      ? (breakdown as { byCat?: unknown }).byCat
      : undefined;
  if (!byCat || typeof byCat !== 'object') return { gross, net };
  for (const key of categories) {
    const raw = (byCat as Record<string, unknown>)[key];
    if (raw === undefined || raw === null) continue;
    let value: Decimal;
    try {
      value = new Decimal(typeof raw === 'string' ? raw : String(raw));
    } catch {
      continue;
    }
    if (!value.isFinite()) continue;
    net = net.plus(value);
    if (value.isPositive()) gross = gross.plus(value);
  }
  return { gross, net };
}
