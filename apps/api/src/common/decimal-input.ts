import { Matches, type ValidationArguments, type ValidationOptions } from 'class-validator';
import { msg, msgWith, type ParameterizedKey } from './errors';

/**
 * The shapes an amount is allowed to take on the way in, one per column shape.
 *
 * Money never floats in this application, and the wire is where that promise is
 * either kept or lost: once a value has been through `JSON.parse` as a number it
 * is a double, and no amount of Decimal downstream puts back the digits it
 * dropped. So every route that writes to a Decimal column takes the amount as a
 * decimal string, the string travels to the column untouched, and a JSON number
 * is refused rather than spelled out into the decimal that double really is.
 *
 * That refusal is the decision of 2026-08-03, taken while the application was
 * still private and its only user sent strings from both shipped callers (the
 * browser and the MCP server): every change a self-hoster would have had to make
 * was free on that day, and stopped being free the day the repository went
 * public. What it replaced was a `@DecimalInput` decorator that quantized an
 * incoming number to the column's decimals, which kept a pre-string script
 * working at the price of writing a rounded figure nobody could see was rounded.
 *
 * The digit counts are the columns' own (see schema.prisma). A value wider than
 * its column used to reach PostgreSQL and come back as a numeric overflow, which
 * is a 500 for what is plainly a bad request; bounding the pattern answers 400.
 */

/**
 * One accepted shape: the pattern a field is held to, the sentence that says so,
 * and the figures that sentence quotes.
 *
 * `quoted` exists so the sentence cannot drift from the pattern. Both are built
 * below out of the same two constants, so a column that grows a decimal changes
 * the regex and the message in the same edit, and a message quoting a count the
 * pattern no longer enforces is not a thing anyone can write by accident.
 */
export interface DecimalShape {
  readonly pattern: RegExp;
  readonly key: ParameterizedKey;
  readonly quoted: readonly string[];
}

/**
 * A plain decimal shape: so many digits before the point, so many after, signed
 * or not. The pattern is generated rather than spelled so that `quoted` and the
 * regex can never disagree.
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
 * which keep ten decimals fewer than the held quantity above. A share count typed to
 * eighteen decimals would reach PostgreSQL and come back a numeric overflow, so the
 * pattern is the column's own and answers 400.
 */
export const LOT_DECIMAL = decimalShape('decimal.lotDecimal', {
  integerDigits: 30,
  decimals: 8,
});

/** An amount that may be negative (a balance, a signed operation): Decimal(38,2). */
export const AMOUNT = decimalShape('decimal.amount', {
  integerDigits: 36,
  decimals: 2,
  signed: true,
});

/** An amount that never is (invested, fees paid, a loan's principal): Decimal(38,2). */
export const POSITIVE_AMOUNT = decimalShape('decimal.positiveAmount', {
  integerDigits: 36,
  decimals: 2,
});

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
 * The pattern only ever matches a string, so a JSON number fails it like any other
 * wrong shape would. What the message option adds is the reason: told "wrong format"
 * about `12.34`, a caller reads it as a quarrel over the separator and sends `12,34`
 * next. Told the value has to travel as text, they send `"12.34"`, which is the one
 * form that reaches the column with the digits it was typed with.
 */
export function DecimalString(shape: DecimalShape): PropertyDecorator {
  return Matches(shape.pattern, saysDecimal(shape));
}

/**
 * The same field, on a column an empty string is allowed to empty again.
 *
 * A figure the reader states about themselves rather than about a market -- what they
 * have paid into a capped envelope -- can be wrong, and taking it back has to be possible
 * or the first typo is permanent. Every optional text field on the accounts route already
 * clears on an empty string, so this is that contract reaching the money columns rather
 * than a second convention: the caller sends `""`, the column goes back to null, and the
 * screens go back to saying they do not know.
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
