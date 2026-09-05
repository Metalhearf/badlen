import {
  formatEur as formatEurShared,
  formatNumber as formatNumberShared,
  formatPct as formatPctShared,
  maskAmountsIn,
  maskedEur as maskedEurShared,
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

/**
 * Narrow a value handed in by a recharts tooltip callback.
 *
 * recharts 3 widened those callbacks, because a tooltip can fire with no payload:
 * a formatter receives `ValueType | undefined` and a label a `ReactNode`, where
 * recharts 2 simply claimed `number`. Every chart in the app plots numbers on
 * both, so the narrowing belongs here once instead of at each call site. Number() is
 * enough: a real value passes through untouched, and a missing one reaches the
 * formatters as NaN either way.
 */
export const chartNumber = (v: unknown): number => Number(v);

export function formatEur(
  value: Parameters<typeof formatEurShared>[0],
  opts: { compact?: boolean; decimals?: number } = {},
): string {
  return formatEurShared(value, { ...opts, locale: activeLocale() });
}

/**
 * The same amount with its digits replaced by dots, for privacy mode. It comes from
 * the shared module rather than from a literal here so that the placeholder sits where
 * the reader's own amounts sit: `•••• €` in French, `€••••` in English.
 */
export function maskedEur(): string {
  return maskedEurShared(activeLocale());
}

/**
 * Every amount inside an already-composed string, masked. What needs this is prose
 * carrying a figure — a sentence from the API, a label built by a translation — where
 * the amount is no longer a value the code can wrap, only characters in a string.
 * The recognition lives beside `formatEur` in the shared module and is derived from it,
 * so the two cannot describe an amount differently.
 */
export function maskAmounts(text: string): string {
  return maskAmountsIn(text, activeLocale());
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
