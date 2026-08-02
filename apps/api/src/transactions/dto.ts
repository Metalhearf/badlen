import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { TRANSACTION_TYPES, type TransactionType } from '@badlen/shared';
import { AMOUNT, ISO_DAY, POSITIVE_AMOUNT } from '../common/decimal-input';

/**
 * Amounts travel as decimal strings and land in a Decimal(38,2) column untouched.
 * Never `IsNumber` here: a signed amount read through a float is a cent waiting to be
 * lost, and this is the surface a person types into. The shapes are the ones every
 * other write surface uses, `AMOUNT` being the signed one and `POSITIVE_AMOUNT` the
 * one fees and taxes carry, since they are amounts withheld.
 */

/** A transaction entered by hand, on one of the caller's own accounts. */
export class CreateTransactionDto {
  @IsString()
  accountId!: string;

  @Matches(ISO_DAY)
  date!: string;

  @Matches(AMOUNT)
  amount!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  label!: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsIn(TRANSACTION_TYPES)
  type?: TransactionType | null;

  @IsOptional()
  @Matches(POSITIVE_AMOUNT)
  fee?: string | null;

  @IsOptional()
  @Matches(POSITIVE_AMOUNT)
  tax?: string | null;

  @IsOptional()
  @IsString()
  categoryId?: string | null;
}

/**
 * Every field of an operation, imported or not, and every one of them optional: an
 * absent key leaves the column alone. A null clears the four columns the schema lets
 * stand empty (`type`, `fee`, `tax`, `categoryId`); it is refused on `date`, `amount`
 * and `label`, which are NOT NULL and without which the row is not an operation.
 * `dedupHash` and `source` are absent by design and cannot be reached from here, see
 * TransactionsService.update.
 */
export class PatchTransactionDto {
  // `@ValidateIf` rather than `@IsOptional` on the three columns that cannot be emptied,
  // because `@IsOptional` skips every rule on a null as well as on an absent key. That
  // let `{"date": null}` reach `new Date(null)` in the service, which is 1970-01-01, so
  // the operation moved silently to the epoch and every month it was counted in changed;
  // `{"amount": null}` and `{"label": null}` reached the NOT NULL column itself and came
  // back a 500. Running the rule whenever the key is present makes all three the 400 a
  // body that names a column and hands it nothing always was.
  @ValidateIf((o: PatchTransactionDto) => o.date !== undefined)
  @Matches(ISO_DAY)
  date?: string;

  @ValidateIf((o: PatchTransactionDto) => o.amount !== undefined)
  @Matches(AMOUNT)
  amount?: string;

  @ValidateIf((o: PatchTransactionDto) => o.label !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  label?: string;

  @IsOptional()
  @IsIn(TRANSACTION_TYPES)
  type?: TransactionType | null;

  @IsOptional()
  @Matches(POSITIVE_AMOUNT)
  fee?: string | null;

  @IsOptional()
  @Matches(POSITIVE_AMOUNT)
  tax?: string | null;

  @IsOptional()
  @IsString()
  categoryId?: string | null;
}
