import {
  formatEur as formatEurShared,
  formatNumber as formatNumberShared,
  formatPct as formatPctShared,
  maskAmountsIn,
  maskedEur as maskedEurShared,
  percentSign,
  type Locale,
} from '@badlen/shared';
import { readLangPref } from './preferences';

/**
 * Every figure on screen goes through here, so switching language switches the punctuation
 * with it. The formatting itself lives in the shared package, which the API also uses for
 * the sentences it composes; this module only injects the language the reader picked.
 *
 * The locale is read from storage on each call rather than from a React context, because
 * these are plain functions called from tooltips, axis formatters and table cells.
 */
export function activeLocale(): Locale {
  return readLangPref();
}

/**
 * Narrow a value handed in by a recharts tooltip callback, which can fire with no payload.
 * Every chart in the app plots numbers, so the narrowing belongs here once instead of at
 * each call site: a real value passes through untouched, a missing one reaches the
 * formatters as NaN.
 */
export const chartNumber = (v: unknown): number => Number(v);

export function formatEur(
  value: Parameters<typeof formatEurShared>[0],
  opts: { compact?: boolean; decimals?: number } = {},
): string {
  return formatEurShared(value, { ...opts, locale: activeLocale() });
}

/** An estimate, to the euro and to the hundred above 10 k€: a projection has no cents. */
export function formatEstimate(value: number): string {
  const step = Math.abs(value) >= 10_000 ? 100 : 1;
  return formatEur(Math.round(value / step) * step, { decimals: 0 });
}

/**
 * The same amount with its digits replaced by dots, for privacy mode. From the shared
 * module rather than a literal here, so the placeholder sits where the reader's own
 * amounts sit: `•••• €` in French, `€••••` in English.
 */
export function maskedEur(): string {
  return maskedEurShared(activeLocale());
}

/**
 * Every amount inside an already-composed string, masked: prose carrying a figure the code
 * can no longer wrap. The recognition lives beside `formatEur` and is derived from it, so
 * the two cannot describe an amount differently.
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

/** A share of a target in whole percent, which reads 100 only once the target is reached. */
export function progressPercent(share: number): number {
  const pct = Math.round(share * 100);
  return share < 1 ? Math.min(pct, 99) : pct;
}

/** The sign after a figure formatted some other way, in the reader's language. */
export const pctSign = (): string => percentSign(activeLocale());

/** A signed percentage, e.g. "+12,5 %" / "-3,2 %". Used for variations. */
export function formatPct(value: number, decimals = 1): string {
  return formatPctShared(value, { decimals, sign: true, locale: activeLocale() });
}

export function signClass(value: number): 'text-positive' | 'text-negative' | 'text-ink-soft' {
  if (value > 0) return 'text-positive';
  if (value < 0) return 'text-negative';
  return 'text-ink-soft';
}
