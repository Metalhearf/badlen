import {
  formatEur as formatEurShared,
  formatNumber as formatNumberShared,
  formatPct as formatPctShared,
  type Locale,
} from '@badlen/shared';
import { readLangPref } from './prefs';

/**
 * Every figure on screen goes through here, so that switching language switches
 * the punctuation with it: a French reader gets "1 234,56 €", an English one
 * "€1,234.56". The formatting itself lives in the shared package, which the API
 * also uses for the sentences it composes; this module only injects the language
 * the reader picked.
 *
 * The locale is read from storage on each call rather than from a React context,
 * because these are plain functions called from tooltips, axis formatters and
 * table cells. It is a cheap read, and the formatters that follow cost more.
 */
export function activeLocale(): Locale {
  return readLangPref();
}

export function formatEur(
  value: Parameters<typeof formatEurShared>[0],
  opts: { compact?: boolean; decimals?: number } = {},
): string {
  return formatEurShared(value, { ...opts, locale: activeLocale() });
}

/** A plain number, e.g. a quantity of shares or a rate typed by the user. */
export function formatNumber(
  value: number,
  opts: { decimals?: number; maxDecimals?: number } = {},
): string {
  return formatNumberShared(value, { ...opts, locale: activeLocale() });
}

/** An unsigned percentage, e.g. "12,5 %" / "12.5 %". */
export function formatPercent(value: number, decimals = 1): string {
  return formatPctShared(value, { decimals, locale: activeLocale() });
}

/** A signed percentage, e.g. "+12,5 %" / "-3,2 %". Used for variations. */
export function formatPct(value: number, decimals = 1): string {
  return formatPctShared(value, { decimals, sign: true, locale: activeLocale() });
}

export function signClass(value: number): 'text-positive' | 'text-negative' | 'text-ink-soft' {
  if (value > 0) return 'text-positive';
  if (value < 0) return 'text-negative';
  return 'text-ink-soft';
}
