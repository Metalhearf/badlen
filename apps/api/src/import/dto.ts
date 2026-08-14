import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { says } from '../common/dto-message';

/**
 * One transaction as `commit` takes it. The only DTO left here: the CSV mapping, the AI
 * preview payload and the triage file list went with the routes that read them, none of
 * which had a caller.
 *
 * No `dedupHash`, and that is a decision rather than an omission. `commit` used to take
 * one and prefer it over the one it computes, which gave a caller a way to name a line
 * itself; the dry run never honoured it, so a batch reviewed before writing did not
 * necessarily describe what got written. Identity is the import's to decide now, out of
 * the batch alone (`batchDedupKeys` in @badlen/shared), which is also what lets a
 * statement carrying the same operation twice keep both lines without either the caller
 * or the ledger inventing anything to tell them apart.
 */
export class StagedItemDto {
  @IsString(says('import.dateNotText')) date!: string;
  @IsString(says('import.amountNotText')) amount!: string;
  @IsString(says('import.labelNotText')) label!: string;
  @IsOptional() @IsString(says('import.currencyNotText')) currency?: string;
  @IsOptional() @IsString(says('import.categoryNotText')) category?: string;
  @IsOptional() @IsString(says('import.feeNotText')) fee?: string;
  @IsOptional() @IsString(says('import.taxNotText')) tax?: string;
  // Flag the reconcile report carries, echoed back by a client passing an item through
  // verbatim; ignored on commit but allowed so whitelist validation does not reject it.
  @IsOptional() @IsBoolean(says('import.isDuplicateNotBoolean')) isDuplicate?: boolean;
}
