import { IsIn, IsOptional, ValidateIf } from 'class-validator';
import { DecimalString, LOT_DECIMAL, POSITIVE_AMOUNT } from '../common/decimal-input';
import { StatableDay } from '../common/day-input';
import { saysLimit } from '../common/dto-message';

/** The two directions a lot can go. */
const LOT_SIDES = ['buy', 'sell'] as const;
type LotSide = (typeof LOT_SIDES)[number];

/**
 * One dated lot, as the reader types it. The gross amount is computed on the way in, not
 * a field, so it cannot contradict the other two. Decimal strings only
 * (common/decimal-input.ts).
 */
export class CreateLotDto {
  @StatableDay('lot.dateFormat')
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
 * Correcting one lot: an absent key leaves the column alone; `null` clears the fee only.
 * `@ValidateIf` rather than `@IsOptional` on the other four, which would skip validation
 * on `null` too and let a Decimal of null throw a 500.
 */
export class PatchLotDto {
  @ValidateIf((o: PatchLotDto) => o.date !== undefined)
  @StatableDay('lot.dateFormat')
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
