import { Decimal } from 'decimal.js';

/** Compact and full money formatting for the fr-FR locale. */
export function formatEur(value: Decimal.Value, opts: { compact?: boolean } = {}): string {
  const n = new Decimal(value).toNumber();
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    notation: opts.compact ? 'compact' : 'standard',
    maximumFractionDigits: opts.compact ? 1 : 2,
  }).format(n);
}

/** Signed percentage, e.g. "+12.5 %" / "-3.2 %". */
export function formatPct(pct: number): string {
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1).replace('.', ',')} %`;
}

export function signClass(value: number): 'text-positive' | 'text-negative' | 'text-ink-soft' {
  if (value > 0) return 'text-positive';
  if (value < 0) return 'text-negative';
  return 'text-ink-soft';
}
