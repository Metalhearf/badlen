import { IsIn, IsOptional, Matches, ValidateIf } from 'class-validator';
import { DecimalString, ISO_DAY, LOT_DECIMAL, POSITIVE_AMOUNT } from '../common/decimal-input';
import { says, saysLimit } from '../common/dto-message';

/** The two directions a lot can go. */
const LOT_SIDES = ['buy', 'sell'] as const;
type LotSide = (typeof LOT_SIDES)[number];

/**
 * One dated lot, as the reader types it: a day, a direction, a number of units, what
 * one unit cost, and the fee paid on the order.
 *
 * The gross amount is not a field. It is the quantity times the unit price, computed on
 * the way in, because a reader who types all three can type a third figure that
 * contradicts the first two and nothing here could tell which of them was meant.
 *
 * Quantities and prices travel as decimal strings and land in their Decimal columns
 * untouched, and a JSON number is refused. That is the rule on every amount-bearing
 * route now (common/decimal-input.ts); this one never accepted anything else, having
 * never had a caller but the form, and a fraction of a coin read through a float loses
 * exactly the digits it was typed for.
 */
export class CreateLotDto {
  @Matches(ISO_DAY, says('lot.dateFormat'))
  date!: string;

  @IsIn(LOT_SIDES, saysLimit('lot.sideUnknown'))
  side!: LotSide;

  @DecimalString(LOT_DECIMAL)
  quantity!: string;

  /** Zero is a shape this accepts: a free allocation of shares really did cost nothing. */
  @DecimalString(LOT_DECIMAL)
  unitPrice!: string;

  /** The fee paid on this one order. `null` and an absent key both mean none was stated. */
  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  fee?: string | null;
}

/**
 * Correcting one lot: any of its five fields, one at a time or together. An absent key
 * leaves the column alone; `null` clears the fee, the only one of them allowed to stand
 * empty.
 *
 * `@ValidateIf` rather than `@IsOptional` on the four that cannot be cleared, because
 * `@IsOptional` skips every validator on `null` as well as on an absent key: it would
 * let `{"quantity": null}` reach the service, where a Decimal of null throws and the
 * caller is answered 500 for what is plainly a bad request.
 */
export class PatchLotDto {
  @ValidateIf((o: PatchLotDto) => o.date !== undefined)
  @Matches(ISO_DAY, says('lot.dateFormat'))
  date?: string;

  @ValidateIf((o: PatchLotDto) => o.side !== undefined)
  @IsIn(LOT_SIDES, saysLimit('lot.sideUnknown'))
  side?: LotSide;

  @ValidateIf((o: PatchLotDto) => o.quantity !== undefined)
  @DecimalString(LOT_DECIMAL)
  quantity?: string;

  @ValidateIf((o: PatchLotDto) => o.unitPrice !== undefined)
  @DecimalString(LOT_DECIMAL)
  unitPrice?: string;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  fee?: string | null;
}
