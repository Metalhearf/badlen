import { Matches, type ValidationArguments, type ValidationOptions } from 'class-validator';
import type { Decimal } from 'decimal.js';
import { fitsMoneyColumn, MONEY_CEILING, MONEY_COLUMN } from '@badlen/shared';
import { msg, msgWith, type ParameterizedKey } from './errors';

// The shapes an amount may take on the way in, with the columns' own digit counts. A JSON
// number is refused: once parsed it is a double, and its lost digits do not come back.

/** One accepted shape: the pattern, its sentence, and the figures the sentence quotes. */
export interface DecimalShape {
  readonly pattern: RegExp;
  readonly key: ParameterizedKey;
  readonly quoted: readonly string[];
}

/** Generated rather than spelled so `quoted` and the regex cannot disagree. */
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

/** A dated lot's quantity or unit price: Decimal(38,8). */
export const LOT_DECIMAL = decimalShape('decimal.lotDecimal', {
  integerDigits: 30,
  decimals: 8,
});

/** An amount that may be negative (a balance, a signed operation): Decimal(38,2). */
export const AMOUNT = decimalShape('decimal.amount', { ...MONEY_COLUMN, signed: true });

/** An amount that never is (invested, fees paid, a loan's principal): Decimal(38,2). */
export const POSITIVE_AMOUNT = decimalShape('decimal.positiveAmount', MONEY_COLUMN);

/** The widest figure a money column holds, at the precision it holds it. */
export const AMOUNT_CEILING = MONEY_CEILING;

/** Does a derived figure fit a money column? Valid inputs can still multiply past it. */
export function fitsAmountColumn(value: Decimal.Value): boolean {
  return fitsMoneyColumn(value);
}

/** Its own builder: `100.0000` is in and `100.0001` is out, which no `\d{1,3}` says. */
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

/** A money or quantity field; a JSON number fails it with its own sentence. */
export function DecimalString(shape: DecimalShape): PropertyDecorator {
  return Matches(shape.pattern, saysDecimal(shape));
}

/** The same, where an empty string clears a figure the reader states about themselves. */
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
