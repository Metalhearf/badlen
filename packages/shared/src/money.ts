import { Decimal } from 'decimal.js';
import { BCP47, DEFAULT_LOCALE, type Locale } from './locale.js';

/**
 * Money is always computed with Decimal, never a JS float. Amounts are valued in
 * EUR for aggregation. Only the helpers below are consumed in production.
 */

/**
 * An amount held in a JS number, written out as the decimal that number really is.
 *
 * A JSON number has already been through a double by the time anything reads it, so
 * this never restores what the wire lost; what it does is stop the loss from growing.
 * `String(1e-7)` is `"1e-7"`, which no decimal column and no decimal pattern accepts,
 * and handing the raw number to Prisma leaves the rounding to whoever runs the query.
 * Here the value is spelled out in full, without an exponent, quantized to the number
 * of decimals the column keeps, so what gets stored is decided in one visible place.
 *
 * The rounding matches PostgreSQL's own on a `numeric(p,s)` column: nearest, and away
 * from zero when equidistant, so a value that travels through this helper lands where
 * it would have landed anyway.
 */
export function toDecimalString(value: number, decimals: number): string {
  return new Decimal(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toFixed();
}

/**
 * A quantity times a unit value, in cents, without a float in the middle.
 *
 * The browser does this one multiplication on money (a count of objects times what
 * one is worth) before posting the result as a balance. `3 * 0.1` is
 * `0.30000000000000004` in JS, and the reader who typed 3 and 0,10 has no way to see
 * where the extra digits came from.
 */
export function multiplyToCents(quantity: Decimal.Value, unitValue: Decimal.Value): string {
  return new Decimal(quantity).mul(unitValue).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed();
}

/**
 * The same amount, restated for a different quantity, so the unit cost is untouched.
 *
 * Correcting a quantity without correcting what it cost moves the cost basis per unit
 * by the whole ratio: a quantity divided by ten multiplies the price paid per share by
 * ten, and the latent gain at the top of the positions page turns into a loss that
 * never happened. This is the figure that keeps it still, and the correction form
 * offers it rather than applying it: the reverse mistake exists too, a right amount
 * beside a wrong quantity, and there the reader's own figure has to survive.
 *
 * Both quantities are decimal strings straight from a field or a column, never floats:
 * eighteen decimals of a coin quantity do not survive one, and the ratio is where that
 * would show. Null when the quantity on file is zero or absent, which is a ratio with
 * nothing to take it over.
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
 *
 * The browser needs this the moment it puts a total in front of a reader: the funding
 * of a goal is the sum of what its accounts hold, and `Number(a) + Number(b)` on two
 * balances is the defect this whole codebase is written against. Here rather than in
 * the web app because this package is where Decimal already lives and where the rule
 * "money never floats" is stated.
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
 * Which way an amount moved, decided at the precision it will be written in.
 *
 * -1, 0 or 1, and the 0 is the whole point: a move of four tenths of a cent is a rise,
 * but written with two decimals it is `0,00 €`, and a screen that takes its sign and its
 * colour from the raw value puts a green plus in front of a figure that says nothing
 * happened. The sign a reader sees has to come from the figure a reader sees.
 *
 * `withoutPhantomSign` just below answers the same question for the formatter's own
 * purposes; this is it asked out loud, for the callers that colour and sign a figure
 * around that formatter rather than inside it.
 */
export function signAtPrecision(value: Decimal.Value, decimals: number): -1 | 0 | 1 {
  return new Decimal(value).toDecimalPlaces(decimals).comparedTo(0) as -1 | 0 | 1;
}

/**
 * A value that rounds away to nothing at the precision being displayed must not
 * keep its sign. `round2(-0.004)` is JS negative zero, which Intl writes as
 * `-0,00 €` — and because `-0 >= 0` is true, the dashboard's variation card puts a
 * plus in front of that minus and renders `+-0,00 €`. Collapsing to positive zero
 * makes a sub-cent move read exactly like the flat period it is.
 *
 * The precision is passed in because it differs per call: cents in a table, one
 * decimal in compact notation, whole euros in prose.
 */
function withoutPhantomSign(value: Decimal.Value, digits: number): number {
  const d = new Decimal(value);
  return d.toDecimalPlaces(digits).isZero() ? 0 : d.toNumber();
}

/**
 * The `Intl.NumberFormat` for one set of options, built once and then kept.
 *
 * Such a formatter is expensive to build and free to reuse, and the helpers below are
 * called once per amount a screen shows: the operations table formats one per row, and
 * every axis tick and every tooltip goes through here too. Measured in chromium on the
 * 5 200 amounts that table can hold, building one per call costs 176 ms against 5 ms for
 * a kept one, and those 176 ms come back on every re-render.
 *
 * The key is the whole request rather than a list of the fields that matter today: a
 * key spelling out the tag, the notation and the two digit bounds would keep answering
 * with a stale formatter the day an option is added beside them, and this is money, so
 * the failure would be a wrong figure rather than a slow one. A property left
 * undefined is absent from the key exactly as it is absent from the argument, which is
 * what lets Intl fall back to the currency's own default.
 *
 * The map never needs eviction: every option below comes from this file or from a
 * literal at a call site, never from anything a reader types, and the whole product
 * fits in ten formatters.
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
 * Shared EUR formatting, single source for the web and the API. EUR currency
 * style, optional compact notation, 1 decimal in compact and 2 otherwise. The
 * locale drives the separators and where the euro sign sits, so an English reader
 * gets their own punctuation rather than French punctuation.
 *
 * `decimals` overrides that default, which prose needs: an amount named inside a
 * sentence reads as whole euros, while the same amount in a table keeps its cents.
 */
export function formatEur(
  value: Decimal.Value,
  opts: { compact?: boolean; decimals?: number; locale?: Locale } = {},
): string {
  const fractionDigits = opts.decimals ?? (opts.compact ? 1 : 2);
  const n = withoutPhantomSign(value, fractionDigits);
  return numberFormat(BCP47[opts.locale ?? DEFAULT_LOCALE], {
    style: 'currency',
    currency: 'EUR',
    notation: opts.compact ? 'compact' : 'standard',
    minimumFractionDigits: opts.decimals ?? undefined,
    maximumFractionDigits: fractionDigits,
  }).format(n);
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
  return `${plus}${body} %`;
}

/**
 * The dots that stand in for the digits of a masked amount.
 *
 * Four, matching what the reader already sees where a whole amount is replaced, and
 * a fixed count on purpose: a mask as long as the number it hides would still say
 * how big that number is, which is half of what the mode is asked to keep.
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
 * Every compact suffix the locale actually produces, longest first.
 *
 * Asked of the formatter rather than listed here, because the list is not guessable:
 * French says `k M Md Bn` and English `k m bn tn`, and the hand-written list this
 * replaced had `Md` and `bn` from two different languages sitting side by side.
 * Longest first so `Md` is tried before `M`.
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
 * Privacy mode has to find amounts inside prose — a sentence composed by the API, a
 * label built by a translation — where the amount arrives already formatted, inside a
 * single string, with no seam left to hang a component on. So a recognition in text is
 * unavoidable; what is avoidable is describing the amount a second time.
 *
 * A hand-written pattern is that second description, and it drifted the moment a
 * second language arrived: it expected the digits then the sign, so `€18,900.00` did
 * not match and an English reader's amounts stayed on screen with the mode on. Here
 * the pattern is composed from `Intl.NumberFormat.formatToParts` of the very formatter
 * `formatEur` calls: the currency sign, its side of the number, the group and decimal
 * separators and the compact suffixes are all whatever that formatter says they are.
 * A new language, a new currency or a changed notation moves both at once.
 *
 * The probe is a negative, grouped, fractional amount, which is the one value that
 * exercises every part a standard amount can carry.
 */
function eurShape(locale: Locale): EurShape {
  const kept = shapes.get(locale);
  if (kept) return kept;

  const tag = BCP47[locale];
  // The options `formatEur` itself passes for an ordinary amount, so this reuses the
  // formatter it already keeps rather than building an eleventh one.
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
