import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { says } from '../common/dto-message';

/**
 * One transaction as `commit` takes it, and the only DTO here: there is no CSV mapping,
 * no AI preview payload and no triage file list, because there is no route that reads
 * one.
 *
 * No `dedupHash`, and that is a decision rather than an omission. A `commit` that took
 * one and preferred it over the one it computes would give a caller a way to name a line
 * itself, and the dry run does not honour it, so a batch reviewed before writing would
 * not necessarily describe what got written. Identity is the import's to decide, out of
 * the batch alone (`batchDedupKeys` in @badlen/shared), which is also what lets a
 * statement carrying the same operation twice keep both lines without either the caller
 * or the ledger inventing anything to tell them apart.
 *
 * No `category` either, for the reason `canonicalTransactionSchema` gives: the field was
 * taken and never written, and filing an operation is the app's own rules' work.
 */
export class StagedItemDto {
  @IsString(says('import.dateNotText')) date!: string;
  @IsString(says('import.amountNotText')) amount!: string;
  @IsString(says('import.labelNotText')) label!: string;
  @IsOptional() @IsString(says('import.currencyNotText')) currency?: string;
  @IsOptional() @IsString(says('import.feeNotText')) fee?: string;
  @IsOptional() @IsString(says('import.taxNotText')) tax?: string;
  // Flag the reconcile report carries, echoed back by a client passing an item through
  // verbatim; ignored on commit but allowed so whitelist validation does not reject it.
  @IsOptional() @IsBoolean(says('import.isDuplicateNotBoolean')) isDuplicate?: boolean;
}
