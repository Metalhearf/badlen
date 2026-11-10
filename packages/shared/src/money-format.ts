import type { Decimal } from 'decimal.js';
import { BCP47, DEFAULT_LOCALE, type Locale } from './locale.js';
import { signAtPrecision } from './money.js';

/** Kept apart from `money.ts` so formatting a figure never loads decimal.js on the first screen. */

/**
 * A value that rounds away at the displayed precision must not keep its sign: Intl writes
 * negative zero `-0,00 €`, and a variation card then renders `+-0,00 €`. `toFixed` rounds
 * the double's exact value half away from zero, as Intl does.
 */
function withoutPhantomSign(value: Decimal.Value, digits: number): number {
  const n = Number(value);
  return Number(n.toFixed(digits)) === 0 ? 0 : n;
}

/**
 * The `Intl.NumberFormat` for one set of options, built once and kept: thousands of
 * amounts per render. Keyed on the whole request, so a new option never answers with a
 * stale formatter. No eviction: options come from code, never from a reader.
 */
const formatters = new Map<string, Intl.NumberFormat>();

function numberFormat(tag: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${tag}|${JSON.stringify(options)}`;
  const kept = formatters.get(key);
  if (kept) return kept;
  const made = new Intl.NumberFormat(tag, options);
  formatters.set(key, made);
  return made;
}

/**
 * The compact prefix and the currency symbol are one block, `1 M€`, never `1 M €` as
 * fr-FR `Intl` writes it. Dropped from the formatter's parts, not its string.
 */
function joinCompactUnit(parts: Intl.NumberFormatPart[]): string {
  return parts
    .filter((p, i) => {
      const around = [parts[i - 1]?.type, parts[i + 1]?.type];
      return p.type !== 'literal' || !(around.includes('compact') && around.includes('currency'));
    })
    .map((p) => p.value)
    .join('');
}

/**
 * Shared EUR formatting, for the web and the API: one decimal in compact notation and two
 * otherwise. `decimals` overrides it, for an amount named in prose.
 */
export function formatEur(
  value: Decimal.Value,
  opts: { compact?: boolean; decimals?: number; locale?: Locale } = {},
): string {
  const fractionDigits = opts.decimals ?? (opts.compact ? 1 : 2);
  const n = withoutPhantomSign(value, fractionDigits);
  const formatter = numberFormat(BCP47[opts.locale ?? DEFAULT_LOCALE], {
    style: 'currency',
    currency: 'EUR',
    notation: opts.compact ? 'compact' : 'standard',
    minimumFractionDigits: opts.decimals ?? undefined,
    maximumFractionDigits: fractionDigits,
  });
  return opts.compact ? joinCompactUnit(formatter.formatToParts(n)) : formatter.format(n);
}

/** A plain number with a fixed number of decimals, in the locale's punctuation. */
export function formatNumber(
  value: Decimal.Value,
  opts: { decimals?: number; maxDecimals?: number; locale?: Locale } = {},
): string {
  const { decimals, maxDecimals } = opts;
  const n = withoutPhantomSign(value, maxDecimals ?? decimals ?? 0);
  return numberFormat(BCP47[opts.locale ?? DEFAULT_LOCALE], {
    minimumFractionDigits: decimals ?? 0,
    maximumFractionDigits: maxDecimals ?? decimals ?? 0,
  }).format(n);
}

/**
 * A percentage already expressed in percent (12.5 means 12.5 %). `sign` forces a
 * leading plus on gains, which a variation needs and a share does not.
 */
/** What follows a percentage: a thin space then the sign in French, the sign alone in English. */
export const percentSign = (locale: Locale = DEFAULT_LOCALE): string =>
  locale === 'en' ? '%' : '\u202f%';

export function formatPct(
  value: number,
  opts: { decimals?: number; sign?: boolean; locale?: Locale } = {},
): string {
  const decimals = opts.decimals ?? 1;
  const body = formatNumber(value, { decimals, locale: opts.locale });
  const plus = opts.sign && signAtPrecision(value, decimals) === 1 ? '+' : '';
  return `${plus}${body}${percentSign(opts.locale)}`;
}

/** The dots of a masked amount: a fixed count, or the mask would say how big it is. */
const MASK_DIGITS = '••••';

/** The parts `Intl` uses for the number itself, as opposed to what frames it. */
const NUMBER_PARTS = new Set(['integer', 'group', 'decimal', 'fraction', 'compact']);

function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A separator as a pattern. Whitespace matches as `\s`: French groups with U+202F, and a
 * string through JSON or a clipboard may carry another space.
 */
function separatorPattern(value: string): string {
  return /^\s+$/.test(value) ? '\\s' : escapeForRegExp(value);
}

/**
 * Every compact suffix the locale produces, longest first: French `k M Md Bn`, English
 * `k m bn tn`.
 */
function compactSuffixes(tag: string): string[] {
  const compact = numberFormat(tag, {
    style: 'currency',
    currency: 'EUR',
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  const found = new Set<string>();
  for (let exponent = 3; exponent <= 15; exponent += 3) {
    const part = compact.formatToParts(10 ** exponent).find((p) => p.type === 'compact');
    if (part) found.add(part.value);
  }
  return [...found].sort((a, b) => b.length - a.length);
}

interface EurShape {
  /** Matches an amount `formatEur` wrote, anywhere in a longer string. */
  pattern: RegExp;
  /** What one of those amounts becomes when the reader has asked for privacy. */
  mask: string;
}

const shapes = new Map<Locale, EurShape>();

/**
 * What an amount looks like in one language, read off the formatter that writes it, so
 * privacy mode can find amounts already formatted inside prose: a hand-written pattern
 * missed `€18,900.00`. The probe, a negative grouped fractional amount, exercises every
 * part.
 */
function eurShape(locale: Locale): EurShape {
  const kept = shapes.get(locale);
  if (kept) return kept;

  const tag = BCP47[locale];
  // The options `formatEur` passes, so its kept formatter is reused.
  const standard = numberFormat(tag, {
    style: 'currency',
    currency: 'EUR',
    notation: 'standard',
    maximumFractionDigits: 2,
  });
  const parts = standard.formatToParts(-1234.56);
  const first = parts.findIndex((p) => NUMBER_PARTS.has(p.type));
  const last = parts.length - 1 - [...parts].reverse().findIndex((p) => NUMBER_PARTS.has(p.type));

  const group = parts.find((p) => p.type === 'group')?.value ?? '';
  const decimal = parts.find((p) => p.type === 'decimal')?.value ?? '';
  const number =
    '\\d+' +
    (group ? `(?:${separatorPattern(group)}\\d+)*` : '') +
    (decimal ? `(?:${separatorPattern(decimal)}\\d+)?` : '') +
    `(?:\\s*(?:${compactSuffixes(tag).map(escapeForRegExp).join('|')}))?`;

  // The sign is optional, to catch positive amounts; a literal accepts any spacing.
  const framing = (part: Intl.NumberFormatPart): string =>
    part.type === 'literal'
      ? '\\s*'
      : part.type === 'minusSign' || part.type === 'plusSign'
        ? `(?:${escapeForRegExp(part.value)})?`
        : escapeForRegExp(part.value);

  const before = parts.slice(0, first).map(framing).join('');
  const after = parts
    .slice(last + 1)
    .map(framing)
    .join('');
  // The mask comes from the same parts, so it sits on the same side as the currency.
  const shape: EurShape = {
    pattern: new RegExp(before + number + after, 'g'),
    mask: parts
      .map((p, i) =>
        i === first
          ? MASK_DIGITS
          : NUMBER_PARTS.has(p.type) || p.type === 'minusSign'
            ? ''
            : p.value,
      )
      .join(''),
  };
  shapes.set(locale, shape);
  return shape;
}

/** A masked amount, punctuated like a real one: `•••• €` in French, `€••••` in English. */
export function maskedEur(locale: Locale = DEFAULT_LOCALE): string {
  return eurShape(locale).mask;
}

/** Every EUR amount inside a string, replaced by `maskedEur`; the words are untouched. */
export function maskAmountsIn(text: string, locale: Locale = DEFAULT_LOCALE): string {
  const { pattern, mask } = eurShape(locale);
  return text.replace(pattern, mask);
}
