import { IsBoolean, IsOptional, IsString } from 'class-validator';

/**
 * One transaction as `commit` takes it. The only DTO left here: the CSV mapping, the AI
 * preview payload and the triage file list went with the routes that read them, none of
 * which had a caller.
 */
export class StagedItemDto {
  @IsString() date!: string;
  @IsString() amount!: string;
  @IsString() label!: string;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() fee?: string;
  @IsOptional() @IsString() tax?: string;
  @IsOptional() @IsString() dedupHash?: string;
  // Flag the reconcile report carries, echoed back by a client passing an item through
  // verbatim; ignored on commit but allowed so whitelist validation does not reject it.
  @IsOptional() @IsBoolean() isDuplicate?: boolean;
}
