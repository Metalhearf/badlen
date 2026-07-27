import { Decimal } from 'decimal.js';

/**
 * Money is always computed with Decimal, never a JS float. Amounts are valued in
 * EUR for aggregation. Only the two helpers below are consumed in production.
 */

/** Percentage change from `base` to `current`, returned as a number (e.g. 12.5 for +12.5%). */
export function pctChange(base: Decimal.Value, current: Decimal.Value): number {
  const b = new Decimal(base);
  if (b.isZero()) return 0;
  return new Decimal(current).minus(b).div(b).mul(100).toNumber();
}

/**
 * Shared EUR formatting (fr-FR locale), single source for the web and the API.
 * EUR currency style, optional compact notation, 1 decimal in compact and 2 otherwise.
 */
export function formatEur(value: Decimal.Value, opts: { compact?: boolean } = {}): string {
  const n = new Decimal(value).toNumber();
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    notation: opts.compact ? 'compact' : 'standard',
    maximumFractionDigits: opts.compact ? 1 : 2,
  }).format(n);
}
