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
 * Percentage change from `base` to `current`, returned as a number (e.g. 12.5 for +12.5%).
 *
 * The ratio is taken over `|base|` so the sign always belongs to the move, never
 * to the baseline: a net worth climbing from -1000 to -500 reads +50%, matching
 * the euros gained shown beside it. Dividing by a signed base flipped that pair
 * apart, and a debt being repaid displayed as a loss.
 */
export function pctChange(base: Decimal.Value, current: Decimal.Value): number {
  const b = new Decimal(base);
  if (b.isZero()) return 0;
  return new Decimal(current).minus(b).div(b.abs()).mul(100).toNumber();
}

/**
 * A value that rounds away to nothing at the precision being displayed must not
 * keep its sign. `round2(-0.004)` is JS negative zero, which Intl writes as
 * `-0,00 €` — and because `-0 >= 0` is true, the dashboard's variation card put a
 * plus in front of that minus and rendered `+-0,00 €`. Collapsing to positive zero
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
  return new Intl.NumberFormat(BCP47[opts.locale ?? DEFAULT_LOCALE], {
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
  return new Intl.NumberFormat(BCP47[opts.locale ?? DEFAULT_LOCALE], {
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
