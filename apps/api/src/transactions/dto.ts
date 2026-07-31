import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { TRANSACTION_TYPES, type TransactionType } from '@badlen/shared';

/**
 * Amounts travel as decimal strings and land in a Decimal(38,2) column untouched.
 * Never `IsNumber` here: a signed amount read through a float is a cent waiting to be
 * lost, and this is the surface a person types into.
 */
const SIGNED_AMOUNT = /^-?\d+(\.\d{1,2})?$/;
/** Fees and taxes are amounts withheld, so they carry no sign. */
const POSITIVE_AMOUNT = /^\d+(\.\d{1,2})?$/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A transaction entered by hand, on one of the caller's own accounts. */
export class CreateTransactionDto {
  @IsString()
  accountId!: string;

  @Matches(ISO_DAY)
  date!: string;

  @Matches(SIGNED_AMOUNT)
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
 * absent key leaves the column alone, a null clears it. `dedupHash` and `source` are
 * absent by design and cannot be reached from here, see TransactionsService.update.
 */
export class PatchTransactionDto {
  @IsOptional()
  @Matches(ISO_DAY)
  date?: string;

  @IsOptional()
  @Matches(SIGNED_AMOUNT)
  amount?: string;

  @IsOptional()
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
