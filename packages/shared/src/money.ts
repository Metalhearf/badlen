import { Decimal } from 'decimal.js';

/**
 * Money is always stored and computed with Decimal, never a JS float.
 * Amounts are kept in their original currency; a valuation currency (EUR by default)
 * is used for aggregation via an FX rate.
 */

export const BASE_CURRENCY = 'EUR';

export interface Money {
  amount: string; // decimal string, e.g. "1234.56"
  currency: string; // ISO 4217, e.g. "EUR"
}

export function money(amount: Decimal.Value, currency = BASE_CURRENCY): Money {
  return { amount: new Decimal(amount).toString(), currency };
}

export function toDecimal(m: Money | Decimal.Value): Decimal {
  if (typeof m === 'object' && m !== null && 'amount' in m) {
    return new Decimal(m.amount);
  }
  return new Decimal(m);
}

/**
 * Convert a Money amount into the valuation currency using a rate expressed as
 * `1 unit of `from` = rate units of `to``.
 */
export function convert(m: Money, to: string, rate: Decimal.Value): Money {
  if (m.currency === to) return m;
  return money(toDecimal(m).mul(new Decimal(rate)), to);
}

/** Percentage change from `base` to `current`, returned as a number (e.g. 12.5 for +12.5%). */
export function pctChange(base: Decimal.Value, current: Decimal.Value): number {
  const b = new Decimal(base);
  if (b.isZero()) return 0;
  return new Decimal(current).minus(b).div(b).mul(100).toNumber();
}

/**
 * Formatage EUR partagé (locale fr-FR), source unique pour le web et l'API.
 * Reproduit exactement le comportement historique: style monnaie EUR, notation
 * compacte optionnelle, 1 décimale en compact et 2 sinon.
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

/** Locale-aware formatting for display. Falls back gracefully for unknown currencies. */
export function formatMoney(m: Money, locale = 'fr-FR'): string {
  const value = toDecimal(m).toNumber();
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: m.currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${value.toLocaleString(locale)} ${m.currency}`;
  }
}
