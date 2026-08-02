import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';
import { toDecimalString } from '@badlen/shared';

/**
 * The shapes an amount is allowed to take on the way in, one per column shape.
 *
 * Money never floats in this application, and the wire is where that promise is
 * either kept or lost: once a value has been through `JSON.parse` as a number it
 * is a double, and no amount of Decimal downstream puts back the digits it
 * dropped. So every route that writes to a Decimal column accepts the amount as
 * a decimal string, and the string travels to the column untouched.
 *
 * The digit counts are the columns' own (see schema.prisma). A value wider than
 * its column used to reach PostgreSQL and come back as a numeric overflow, which
 * is a 500 for what is plainly a bad request; bounding the pattern answers 400.
 */

/** A quantity of units held: the Decimal(38,18) column, never signed. */
export const QUANTITY = /^\d{1,20}(\.\d{1,18})?$/;

/**
 * A dated lot's quantity or unit price: the two Decimal(38,8) columns of the lot table,
 * which keep ten decimals fewer than the held quantity above. A share count typed to
 * eighteen decimals would reach PostgreSQL and come back a numeric overflow, so the
 * pattern is the column's own and answers 400.
 */
export const LOT_DECIMAL = /^\d{1,30}(\.\d{1,8})?$/;

/** An amount that may be negative (a balance, a signed operation): Decimal(38,2). */
export const AMOUNT = /^-?\d{1,36}(\.\d{1,2})?$/;

/** An amount that never is (invested, fees paid, a loan's principal): Decimal(38,2). */
export const POSITIVE_AMOUNT = /^\d{1,36}(\.\d{1,2})?$/;

/** A percentage between 0 and 100, up to four decimals: the Decimal(n,4) columns. */
export const PERCENT = /^(100(\.0{1,4})?|\d{1,2}(\.\d{1,4})?)$/;

/** A day, the way the balance history and the operations are keyed. */
export const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** How many decimals each shape's column keeps, for the number path below. */
const DECIMALS = new Map<RegExp, number>([
  [QUANTITY, 18],
  [AMOUNT, 2],
  [POSITIVE_AMOUNT, 2],
  [PERCENT, 4],
]);

/**
 * A money or quantity field that has to keep accepting a JSON number as well.
 *
 * Two forms arrive here and both are accepted. A decimal string is what a person
 * typed, and it lands in its Decimal column exactly as typed: a quantity of
 * 0.123456789012345678 coins survives, which it does not when it is read through
 * a float. A JSON number is the older form, still sent by any script written
 * against this API before the string form arrived; it has already lost whatever a
 * double loses, so it is written out here as the decimal that double really is,
 * quantized to what the column keeps, instead of being handed to Prisma as a float.
 *
 * The two forms are not equal and are not meant to be: a string is refused when
 * it carries more decimals than the column keeps, because silently altering what
 * somebody typed is the failure this whole surface exists to avoid, while a
 * number is quantized because that is already what happens to it today, only
 * further down where nothing can be seen.
 *
 * Which fields carry this decorator is a question of history, not of what the route
 * does. The ten it decorates are exactly the ten that were declared `@IsNumber` until
 * the string form arrived, and a script written against that shape has to keep
 * working; three of them are on `PatchAccountDto` (`PATCH /accounts/:id`: `costBasis`,
 * `loanOriginalPrincipal`, `loanRatePct`), which repairs an account already created.
 * So "a creation route takes a number, a repair route refuses one" is not the rule and
 * never was: `PatchHoldingDto`, `PatchBalanceDto` and both transaction routes,
 * `CreateTransactionDto` included, take the string form only because no caller of
 * theirs ever sent a number, not because of what they do. Refusing one there is a
 * decision of its own, already tested; the ten fields are pinned by name in
 * decimal-input.test.ts, so adding an eleventh is a line somebody has to write.
 */
export function DecimalInput(shape: RegExp): PropertyDecorator {
  const decimals = DECIMALS.get(shape);
  /* c8 ignore next */
  if (decimals === undefined) throw new Error('DecimalInput: unknown shape');
  return applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'number' && Number.isFinite(value)
        ? toDecimalString(value, decimals)
        : value,
    ),
    Matches(shape),
  );
}
