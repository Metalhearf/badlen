import { Decimal } from 'decimal.js';
import { BCP47, DEFAULT_LOCALE, type Locale } from './locale.js';

/**
 * Money is always computed with Decimal, never a JS float. Amounts are valued in
 * EUR for aggregation. Only the helpers below are consumed in production.
 */

/**
 * An amount held in a JS number, written out as the decimal that number really is. It
 * never restores what the wire lost; it stops the loss from growing. `String(1e-7)` is
 * `"1e-7"`, which no decimal column accepts, and handing the raw number to Prisma leaves
 * the rounding to whoever runs the query.
 *
 * The rounding matches PostgreSQL's own on a `numeric(p,s)` column, so a value travelling
 * through here lands where it would have landed anyway.
 */
export function toDecimalString(value: number, decimals: number): string {
  return new Decimal(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toFixed();
}

/**
 * A figure rounded to the two decimals it is written in, and the one rule for it.
 *
 * Four of these stood side by side, three of them called `round2`: one rounded a float
 * with `Math.round(n * 100) / 100`, one in the operations list and one on the positions
 * page rounded through `Decimal`, and a fourth in the demonstration model worked in
 * cents. Two of the four answered different figures for the same input, which is a
 * difference this product cannot carry: `Math.round(1.005 * 100) / 100` is `1`, because
 * the double behind `1.005` is just under it and multiplying by a hundred keeps it there,
 * while rounding the decimal `1.005` gives `1.01`. Seventeen amounts of the fees page went
 * through the float one.
 *
 * So the rule is the decimal one, everywhere: half away from zero, at the precision the
 * figure is written in. It lives here rather than beside the API because the browser
 * rounds figures too, and a rule the web cannot reach is a rule the web rewrites by hand.
 * It takes a `Decimal` as readily as a number, and an amount should hand it one, money is
 * held in `Decimal` end to end, and `toNumber()` on the way in throws away the exactness
 * this is meant to preserve. A number is still accepted for the quantities that are floats
 * in their own right, the percentages and ratios the analytics walk in double precision.
 *
 * Two roundings elsewhere are deliberately not this one, and say so where they stand: the
 * demonstration model bills an order fee in cents, where the one rounding IS the whole
 * conversion and a second division would round twice, and `tintCell` rounds a 0-to-1
 * share for a CSS `color-mix`, which is a shade and not a figure anybody adds up.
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
 * The same amount, restated for a different quantity, so the unit cost is untouched: a
 * quantity divided by ten otherwise multiplies the price paid per share by ten, and the
 * latent gain turns into a loss that never happened. The correction form offers this
 * rather than applying it, because the reverse mistake exists too and there the reader's
 * own figure has to survive.
 *
 * Both quantities are decimal strings, never floats: eighteen decimals of a coin quantity
 * do not survive one. Null on a quantity of zero, which is a ratio with nothing to take
 * it over.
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

/**
 * Amounts added up without a float in the middle, as the amount a column would hold.
 * Here rather than in the web app because this package is where Decimal already lives.
 */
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

/**
 * How far along an amount is toward a target, between 0 and 1.
 *
 * Capped at 1 because what reads it is a progress bar, and null when the target is
 * zero, which is a ratio with nothing to divide by rather than a full bar.
 */
export function progressRatio(amount: Decimal.Value, target: Decimal.Value): number | null {
  const t = new Decimal(target);
  if (t.lte(0)) return null;
  return Math.min(1, new Decimal(amount).div(t).toNumber());
}

/**
 * How many times one amount fits into another, as a figure to show rather than to store.
 *
 * The months a cushion really covers: what the accounts hold, over what a month costs.
 * The division happens in Decimal and only the rounded result becomes a number, so the
 * two amounts never pass through a float on the way. Null when a month costs nothing,
 * which is a count of months with nothing to count.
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
 * An amount divided by a rate per unit, rounded up to the next whole unit.
 *
 * What a projection asks: how many months of contributions cover what is missing. The
 * ceiling is the honest direction, since a part-month of saving has not happened yet.
 * Null when the rate is zero or negative, which never reaches a date.
 */
export function unitsToCover(amount: Decimal.Value, perUnit: Decimal.Value): number | null {
  const rate = new Decimal(perUnit);
  if (rate.lte(0)) return null;
  return Math.ceil(new Decimal(amount).div(rate).toNumber());
}

/**
 * Percentage change from `base` to `current`, returned as a number (e.g. 12.5 for +12.5%).
 *
 * The ratio is taken over `|base|` so the sign always belongs to the move, never
 * to the baseline: a net worth climbing from -1000 to -500 reads +50%, matching
 * the euros gained shown beside it. Dividing by a signed base flips that pair
 * apart, and a debt being repaid displays as a loss.
 */
export function pctChange(base: Decimal.Value, current: Decimal.Value): number {
  const b = new Decimal(base);
  if (b.isZero()) return 0;
  return new Decimal(current).minus(b).div(b.abs()).mul(100).toNumber();
}

/**
 * Which way an amount moved, decided at the precision it will be written in. The 0 is the
 * point: a move of four tenths of a cent is a rise, but written with two decimals it is
 * `0,00 €`, and the sign a reader sees has to come from the figure a reader sees.
 *
 * `withoutPhantomSign` below answers the same question inside the formatter; this is it
 * asked out loud, for callers that colour and sign a figure around one.
 */
export function signAtPrecision(value: Decimal.Value, decimals: number): -1 | 0 | 1 {
  return new Decimal(value).toDecimalPlaces(decimals).comparedTo(0) as -1 | 0 | 1;
}

/**
 * A value that rounds away to nothing at the precision being displayed must not keep its
 * sign. JS negative zero is written `-0,00 €` by Intl, and since `-0 >= 0` is true a
 * variation card puts a plus in front of it and renders `+-0,00 €`.
 *
 * The precision is passed in because it differs per call: cents in a table, one decimal
 * in compact notation, whole euros in prose.
 */
function withoutPhantomSign(value: Decimal.Value, digits: number): number {
  const d = new Decimal(value);
  return d.toDecimalPlaces(digits).isZero() ? 0 : d.toNumber();
}

/**
 * The `Intl.NumberFormat` for one set of options, built once and then kept. Such a
 * formatter is expensive to build and free to reuse, and the helpers below run once per
 * amount a screen shows, which on a full operations table is thousands per render.
 *
 * The key is the whole request rather than the fields that matter today: a key spelling
 * them out would answer with a stale formatter the day an option is added beside them,
 * and this is money, so the failure would be a wrong figure rather than a slow one. An
 * undefined property is absent from the key as it is from the argument, which is what
 * lets Intl fall back to the currency's own default.
 *
 * No eviction: every option comes from this file or from a literal at a call site, never
 * from anything a reader types.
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
 * The compact prefix and the currency symbol are one block: `1 M€`, never `1 M €`. The
 * prefix is the SI one for a million, so it is bound to the symbol it sizes, and the
 * no-break space belongs between the number and that block. `Intl` writes fr-FR with a
 * space on either side of the `M`, which is the one spelling nothing recommends.
 *
 * Dropped off the formatter's own parts rather than off its string, so what disappears is
 * that literal and never a separator that happens to look like it.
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
 * Shared EUR formatting, single source for the web and the API: one decimal in compact
 * notation and two otherwise, with the locale driving the separators and the side the
 * euro sign sits on.
 *
 * `decimals` overrides that default, which prose needs: an amount named inside a sentence
 * reads as whole euros, while the same amount in a table keeps its cents.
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

/**
 * The dots that stand in for the digits of a masked amount. A fixed count on purpose: a
 * mask as long as the number it hides would still say how big that number is.
 */
const MASK_DIGITS = '••••';

/** The parts `Intl` uses for the number itself, as opposed to what frames it. */
const NUMBER_PARTS = new Set(['integer', 'group', 'decimal', 'fraction', 'compact']);

function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A group or decimal separator as a pattern. One made of whitespace is matched by
 * `\s`, which covers the whole family at once: French groups its digits with a narrow
 * no-break space (U+202F), and a string that has travelled through JSON, an editor or
 * a clipboard may carry another of them where the formatter wrote that one.
 */
function separatorPattern(value: string): string {
  return /^\s+$/.test(value) ? '\\s' : escapeForRegExp(value);
}

/**
 * Every compact suffix the locale actually produces, longest first so `Md` is tried
 * before `M`. Asked of the formatter because the list is not guessable: French says
 * `k M Md Bn` and English `k m bn tn`.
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
 * What an amount looks like in one language, read off the formatter that writes it.
 *
 * Privacy mode has to find amounts inside prose, where they arrive already formatted in
 * one string with no seam to hang a component on, so recognising them in text is
 * unavoidable. What is avoidable is describing the amount a second time: a hand-written
 * pattern expecting the digits before the sign misses `€18,900.00` and leaves an English
 * reader's amounts on screen.
 *
 * So the pattern is composed from `formatToParts` of the very formatter `formatEur`
 * calls, and a new language, currency or notation moves both at once. The probe is a
 * negative, grouped, fractional amount, the one value exercising every part.
 */
function eurShape(locale: Locale): EurShape {
  const kept = shapes.get(locale);
  if (kept) return kept;

  const tag = BCP47[locale];
  // The options `formatEur` passes for an ordinary amount, so this reuses the formatter
  // it already keeps rather than building another.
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

  // What frames the number: the sign is optional, because the same shape has to catch
  // a positive amount; a literal is spacing, and the formatter's own no-break space
  // must not be the only thing accepted there.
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
  // The placeholder is the same probe with its number collapsed to dots and its sign
  // dropped: read off the same parts as the pattern, so the two cannot disagree about
  // which side of the amount the currency sits on.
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

/**
 * A masked amount, punctuated like a real one: `•••• €` in French, `€••••` in
 * English. Taken from the same formatter, so the placeholder sits on the side of the
 * number the reader's own amounts sit on rather than on French's.
 */
export function maskedEur(locale: Locale = DEFAULT_LOCALE): string {
  return eurShape(locale).mask;
}

/**
 * Every EUR amount inside a string, replaced by `maskedEur`. The rest of the string is
 * untouched, so a sentence keeps its words and a detail keeps its percentages.
 */
export function maskAmountsIn(text: string, locale: Locale = DEFAULT_LOCALE): string {
  const { pattern, mask } = eurShape(locale);
  return text.replace(pattern, mask);
}

/**
 * The widest figure a money column holds, and at what precision: `Decimal(38, 2)` in
 * schema.prisma, so thirty-six digits before the point and two after.
 *
 * Here rather than beside the DTO decorators because two surfaces write those columns
 * and only one of them used to know the bound: `AddBalanceDto` refused an outsized
 * amount with a sentence while the canonical import schema let the same figure through
 * to PostgreSQL, which answered a numeric overflow — a 500 for what is plainly a bad
 * request. One constant, read by both, is what keeps them from drifting apart again.
 */
export const MONEY_COLUMN = { integerDigits: 36, decimals: 2 } as const;

/**
 * That widest figure as a value.
 *
 * Written out rather than computed: decimal.js rounds every operation to `precision`
 * significant digits, twenty by default, so `1e36 - 0.01` comes back as 1e36 and the
 * ceiling would be one cent above what the column takes.
 */
export const MONEY_CEILING = new Decimal(
  `${'9'.repeat(MONEY_COLUMN.integerDigits)}.${'9'.repeat(MONEY_COLUMN.decimals)}`,
);

/**
 * Does a figure fit a money column?
 *
 * Rounded to the column's own precision first, because that is what the write does: a
 * value a thousandth above the ceiling lands on the ceiling and is in range, and one a
 * thousandth below the next cent up is not.
 */
export function fitsMoneyColumn(value: Decimal.Value): boolean {
  const d = new Decimal(value);
  return d.isFinite() && d.toDecimalPlaces(MONEY_COLUMN.decimals).abs().lte(MONEY_CEILING);
}
