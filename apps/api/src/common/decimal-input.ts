import { Matches, type ValidationArguments, type ValidationOptions } from 'class-validator';
import { Decimal } from 'decimal.js';
import { msg, msgWith, type ParameterizedKey } from './errors';

/**
 * The shapes an amount is allowed to take on the way in, one per column shape.
 *
 * The wire is where "money never floats" is kept or lost: once a value has been through
 * `JSON.parse` as a number it is a double, and no Decimal downstream puts back the digits
 * it dropped. So every route writing to a Decimal column takes a decimal string, and a
 * JSON number is refused rather than quantized, since a decorator that rounds keeps an
 * old caller working at the price of writing a rounded figure nobody can see is rounded.
 *
 * The digit counts are the columns' own (see schema.prisma): a wider value reaches
 * PostgreSQL and comes back a numeric overflow, which is a 500 for a bad request.
 */

/**
 * One accepted shape: the pattern a field is held to, the sentence that says so, and the
 * figures that sentence quotes. `quoted` and the pattern are built from the same
 * constants, so a column that grows a decimal changes both in one edit.
 */
export interface DecimalShape {
  readonly pattern: RegExp;
  readonly key: ParameterizedKey;
  readonly quoted: readonly string[];
}

/**
 * A plain decimal shape: so many digits before the point, so many after, signed or not.
 * Generated rather than spelled so `quoted` and the regex cannot disagree.
 */
function decimalShape(
  key: ParameterizedKey,
  { integerDigits, decimals, signed = false }: DecimalShapeSpec,
): DecimalShape {
  return {
    key,
    quoted: [String(decimals), String(integerDigits)],
    pattern: new RegExp(`^${signed ? '-?' : ''}\\d{1,${integerDigits}}(\\.\\d{1,${decimals}})?$`),
  };
}

interface DecimalShapeSpec {
  integerDigits: number;
  decimals: number;
  signed?: boolean;
}

/** A quantity of units held: the Decimal(38,18) column, never signed. */
export const QUANTITY = decimalShape('decimal.quantity', { integerDigits: 20, decimals: 18 });

/**
 * A dated lot's quantity or unit price: the two Decimal(38,8) columns of the lot table,
 * which keep ten decimals fewer than the held quantity above.
 */
export const LOT_DECIMAL = decimalShape('decimal.lotDecimal', {
  integerDigits: 30,
  decimals: 8,
});

const AMOUNT_DIGITS = { integerDigits: 36, decimals: 2 } as const;

/** An amount that may be negative (a balance, a signed operation): Decimal(38,2). */
export const AMOUNT = decimalShape('decimal.amount', { ...AMOUNT_DIGITS, signed: true });

/** An amount that never is (invested, fees paid, a loan's principal): Decimal(38,2). */
export const POSITIVE_AMOUNT = decimalShape('decimal.positiveAmount', AMOUNT_DIGITS);

/**
 * The widest figure a money column holds, at the precision it holds it.
 *
 * Written out rather than computed: decimal.js rounds every operation to `precision`
 * significant digits, twenty by default, so `1e36 - 0.01` comes back as 1e36 and the
 * ceiling would be one cent above what the column takes.
 */
export const AMOUNT_CEILING = new Decimal(
  `${'9'.repeat(AMOUNT_DIGITS.integerDigits)}.${'9'.repeat(AMOUNT_DIGITS.decimals)}`,
);

/**
 * Does a figure nobody typed fit a money column?
 *
 * The decorators above hold what a caller may send; this holds what a figure computed
 * from rows they were allowed to send may reach, and the two read the same digit count.
 * The two are not the same bound: a line is a Decimal(38,18) quantity times a
 * Decimal(38,8) price, so one holding reaches fifty digits without a single field of it
 * ever having been refused, and a portfolio is the sum of those. A derived figure is
 * therefore out of range for reasons no input check can see, and the write that carries
 * it is the last place it can be noticed before PostgreSQL answers a numeric overflow.
 */
export function fitsAmountColumn(value: Decimal.Value): boolean {
  const d = new Decimal(value);
  return d.isFinite() && d.toDecimalPlaces(AMOUNT_DIGITS.decimals).abs().lte(AMOUNT_CEILING);
}

/**
 * A percentage between 0 and its ceiling, up to four decimals: the Decimal(n,4) columns.
 * Its own builder because the ceiling is a value and not a digit count: `100.0000` is in
 * and `100.0001` is out, which no `\d{1,3}` says.
 */
function percentShape(max: number, decimals: number): DecimalShape {
  const belowCeiling = String(max).length - 1;
  return {
    key: 'decimal.percent',
    quoted: [String(decimals), String(max)],
    pattern: new RegExp(
      `^(${max}(\\.0{1,${decimals}})?|\\d{1,${belowCeiling}}(\\.\\d{1,${decimals}})?)$`,
    ),
  };
}

export const PERCENT = percentShape(100, 4);

/** A day, the way the balance history and the operations are keyed. */
export const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A money or quantity field. One decorator, so a route cannot half-apply the rule.
 *
 * The pattern only matches a string, so a JSON number fails it like any wrong shape. What
 * the message adds is the reason: told "wrong format" about `12.34`, a caller reads a
 * quarrel over the separator and sends `12,34` next.
 */
export function DecimalString(shape: DecimalShape): PropertyDecorator {
  return Matches(shape.pattern, saysDecimal(shape));
}

/**
 * The same field, on a column an empty string is allowed to empty again: a figure the
 * reader states about themselves can be wrong, and taking it back has to be possible or
 * the first typo is permanent. The same contract the optional text fields already have.
 *
 * A field whose value comes from a source keeps `DecimalString` and no way to blank it.
 */
export function ClearableDecimalString(shape: DecimalShape): PropertyDecorator {
  return Matches(new RegExp(`^$|${shape.pattern.source}`), saysDecimal(shape));
}

/** The sentence a decimal field refuses with, and the other one for a JSON number. */
function saysDecimal(shape: DecimalShape): ValidationOptions {
  return {
    message: (args: ValidationArguments) =>
      typeof args.value === 'number'
        ? msg('decimal.numberRefused')
        : msgWith(shape.key, shape.quoted),
  };
}
