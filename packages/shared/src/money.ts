import { Decimal } from 'decimal.js';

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

/**
 * What a charge made `perYear` times a year costs a month and a year. The month is rounded
 * to the cent, so a column of them adds up to the total printed under it.
 */
export function chargeCost(
  amount: Decimal.Value,
  perYear: number,
): { month: string; year: string } {
  const year = new Decimal(amount).mul(perYear);
  return {
    month: year.div(12).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    year: year.toFixed(2),
  };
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
 * The widest figure a money column holds, `Decimal(precision: 38, scale: 2)` in schema.prisma:
 * thirty-six digits before the point, two after. Shared so the DTOs and the canonical import
 * schema refuse the same figures.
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
