import { BigNumber } from '@prisma/orm-postgres/runtime';
import { Decimal } from 'decimal.js';

/**
 * The crossing between the two decimal libraries. Prisma 8 reads a numeric column as a
 * `BigNumber` and refuses anything else on a write; every sum, rate and rounding in this
 * code is written with decimal.js. Both sides go through `toFixed()`, which prints every
 * digit, where `toString()` switches to exponent notation for long values.
 */
export function toDecimal(v: BigNumber): Decimal;
export function toDecimal(v: BigNumber | null): Decimal | null;
export function toDecimal(v: BigNumber | null): Decimal | null {
  return v === null ? null : new Decimal(v.toFixed());
}

export function toBig(v: Decimal | string | number): BigNumber;
export function toBig(v: Decimal | string | number | null): BigNumber | null;
export function toBig(v: Decimal | string | number | null): BigNumber | null {
  if (v === null) return null;
  return new BigNumber(typeof v === 'object' ? v.toFixed() : v);
}

/**
 * A text list column as the code here holds one. The Prisma 7 schema declares these
 * `String[]`, which Prisma 8 reads as a column that may be NULL holding elements that may
 * be NULL, since the migrations never said otherwise; none of these columns stores either.
 */
export function textList(v: readonly (string | null)[] | null): string[] {
  return (v ?? []).filter((item): item is string => item !== null);
}

/**
 * A `LIKE` pattern matching `text` anywhere, its own `%`, `_` and `\` taken literally:
 * `ilike` takes the pattern as written, so a search for `50%` would match `500`.
 */
export function containing(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
