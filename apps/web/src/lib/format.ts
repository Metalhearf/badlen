/** Formatage EUR délégué au paquet partagé (source unique). */
export { formatEur } from '@badlen/shared';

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
