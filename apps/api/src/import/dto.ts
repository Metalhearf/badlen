import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { says } from '../common/dto-message';

/**
 * One transaction as `commit` takes it, and the only DTO here: no CSV mapping, no AI
 * preview payload, because no route reads one.
 *
 * No `dedupHash`: identity is the import's to decide from the batch alone
 * (`batchDedupKeys` in @badlen/shared), or the dry run would not describe what gets
 * written. No `category`: filing is the app's own rules' work.
 */
export class StagedItemDto {
  @IsString(says('import.dateNotText')) date!: string;
  @IsString(says('import.amountNotText')) amount!: string;
  @IsString(says('import.labelNotText')) label!: string;
  @IsOptional() @IsString(says('import.currencyNotText')) currency?: string;
  @IsOptional() @IsString(says('import.feeNotText')) fee?: string;
  @IsOptional() @IsString(says('import.taxNotText')) tax?: string;
  // Echoed back by a client passing a reconcile item through; ignored on commit.
  @IsOptional() @IsBoolean(says('import.isDuplicateNotBoolean')) isDuplicate?: boolean;
}
