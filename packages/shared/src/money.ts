import { Decimal } from 'decimal.js';
import { BCP47, DEFAULT_LOCALE, type Locale } from './locale.js';

/** Money is always computed with Decimal, never a JS float. */

/**
 * An amount held in a JS number, written out as the decimal that number really is:
 * `String(1e-7)` is `"1e-7"`, which no decimal column accepts. Rounds as PostgreSQL does
 * on `numeric(p,s)`.
 */
export function toDecimalString(value: number, decimals: number): string {
  return new Decimal(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toFixed();
}

/**
 * A figure rounded to the two decimals it is written in, half away from zero, in Decimal:
 * `Math.round(1.005 * 100) / 100` is `1`, since the double behind `1.005` is just under
 * it, while the decimal `1.005` rounds to `1.01`. Here so the browser shares the rule.
 * Hand it a `Decimal` for money; a number is for floats in their own right (percentages,
 * ratios).
 */
export function round2(value: Decimal.Value): number {
  return Number(new Decimal(value).toFixed(2));
}

/**
 * A quantity times a unit value, in cents, without a float in the middle: the browser
 * multiplies a count of objects by what one is worth before posting a balance, and
 * `3 * 0.1` is `0.30000000000000004` in JS.
 */
export function multiplyToCents(quantity: Decimal.Value, unitValue: Decimal.Value): string {
  return new Decimal(quantity).mul(unitValue).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed();
}

/**
 * The same amount restated for a different quantity, so the unit cost is untouched: a
 * quantity divided by ten would otherwise multiply the price per share by ten. The
 * correction form offers it rather than applying it. Quantities as decimal strings; null
 * on a quantity of zero.
 */
export function proportionalAmount(
  amount: Decimal.Value,
  fromQuantity: Decimal.Value,
  toQuantity: Decimal.Value,
): string | null {
  const from = new Decimal(fromQuantity);
  if (!from.isFinite() || from.isZero()) return null;
  const scaled = new Decimal(amount).mul(toQuantity).div(from);
  if (!scaled.isFinite()) return null;
  return scaled.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

/** Amounts added up without a float in the middle, as the amount a column would hold. */
export function sumAmounts(values: readonly Decimal.Value[]): string {
  return values
    .reduce((total: Decimal, v) => total.plus(new Decimal(v)), new Decimal(0))
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toFixed(2);
}

/** One amount minus another, to the cent. Signed: the caller reads the sign. */
export function subtractAmounts(from: Decimal.Value, amount: Decimal.Value): string {
  return new Decimal(from)
    .minus(new Decimal(amount))
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toFixed(2);
}

/** How far along an amount is toward a target, capped at 1 for a bar; null on a zero target. */
export function progressRatio(amount: Decimal.Value, target: Decimal.Value): number | null {
  const t = new Decimal(target);
  if (t.lte(0)) return null;
  return Math.min(1, new Decimal(amount).div(t).toNumber());
}

/**
 * How many times one amount fits into another, as a figure to show (the months a cushion
 * covers), divided in Decimal. Null when the divisor is zero.
 */
export function amountRatio(
  amount: Decimal.Value,
  per: Decimal.Value,
  decimals = 1,
): number | null {
  const divisor = new Decimal(per);
  if (divisor.lte(0)) return null;
  return new Decimal(amount)
    .div(divisor)
    .toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP)
    .toNumber();
}

/** The sign of the difference between two amounts, without either becoming a float. */
export function compareAmounts(a: Decimal.Value, b: Decimal.Value): -1 | 0 | 1 {
  return new Decimal(a).comparedTo(new Decimal(b)) as -1 | 0 | 1;
}

/**
 * An amount divided by a rate per unit, rounded up: a part-month of saving has not
 * happened yet. Null when the rate never reaches a date.
 */
export function unitsToCover(amount: Decimal.Value, perUnit: Decimal.Value): number | null {
  const rate = new Decimal(perUnit);
  if (rate.lte(0)) return null;
  return Math.ceil(new Decimal(amount).div(rate).toNumber());
}

/**
 * Percentage change from `base` to `current`, as a number (12.5 for +12.5%). Over `|base|`
 * so the sign belongs to the move: a net worth from -1000 to -500 reads +50%.
 */
export function pctChange(base: Decimal.Value, current: Decimal.Value): number {
  const b = new Decimal(base);
  if (b.isZero()) return 0;
  return new Decimal(current).minus(b).div(b.abs()).mul(100).toNumber();
}

/**
 * Which way an amount moved, at the precision it will be written in: four tenths of a cent
 * reads `0,00 €`, so its sign is 0.
 */
export function signAtPrecision(value: Decimal.Value, decimals: number): -1 | 0 | 1 {
  return new Decimal(value).toDecimalPlaces(decimals).comparedTo(0) as -1 | 0 | 1;
}

/**
 * A value that rounds away at the displayed precision must not keep its sign: Intl writes
 * negative zero `-0,00 €`, and a variation card then renders `+-0,00 €`.
 */
function withoutPhantomSign(value: Decimal.Value, digits: number): number {
  const d = new Decimal(value);
  return d.toDecimalPlaces(digits).isZero() ? 0 : d.toNumber();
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
export function formatPct(
  value: number,
  opts: { decimals?: number; sign?: boolean; locale?: Locale } = {},
): string {
  const body = formatNumber(value, { decimals: opts.decimals ?? 1, locale: opts.locale });
  const plus = opts.sign && value > 0 ? '+' : '';
  return `${plus}${body}\u202f%`;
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

/**
 * The widest figure a money column holds, `Decimal(38, 2)` in schema.prisma: thirty-six
 * digits before the point, two after. Shared so the DTOs and the canonical import schema
 * refuse the same figures.
 */
export const MONEY_COLUMN = { integerDigits: 36, decimals: 2 } as const;

/**
 * That widest figure as a value, written out: decimal.js rounds to twenty significant
 * digits, so `1e36 - 0.01` would come back as 1e36.
 */
export const MONEY_CEILING = new Decimal(
  `${'9'.repeat(MONEY_COLUMN.integerDigits)}.${'9'.repeat(MONEY_COLUMN.decimals)}`,
);

/**
 * Does a figure fit a money column? Rounded to the column's precision first, as the write
 * does.
 */
export function fitsMoneyColumn(value: Decimal.Value): boolean {
  const d = new Decimal(value);
  return d.isFinite() && d.toDecimalPlaces(MONEY_COLUMN.decimals).abs().lte(MONEY_CEILING);
}
