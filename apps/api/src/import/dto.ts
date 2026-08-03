import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { says } from '../common/dto-message';

/**
 * One transaction as `commit` takes it. The only DTO left here: the CSV mapping, the AI
 * preview payload and the triage file list went with the routes that read them, none of
 * which had a caller.
 */
export class StagedItemDto {
  @IsString(says('import.dateNotText')) date!: string;
  @IsString(says('import.amountNotText')) amount!: string;
  @IsString(says('import.labelNotText')) label!: string;
  @IsOptional() @IsString(says('import.currencyNotText')) currency?: string;
  @IsOptional() @IsString(says('import.categoryNotText')) category?: string;
  @IsOptional() @IsString(says('import.feeNotText')) fee?: string;
  @IsOptional() @IsString(says('import.taxNotText')) tax?: string;
  @IsOptional() @IsString(says('import.dedupHashNotText')) dedupHash?: string;
  // Flag the reconcile report carries, echoed back by a client passing an item through
  // verbatim; ignored on commit but allowed so whitelist validation does not reject it.
  @IsOptional() @IsBoolean(says('import.isDuplicateNotBoolean')) isDuplicate?: boolean;
}
