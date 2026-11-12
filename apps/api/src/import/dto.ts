import { Type } from 'class-transformer';
import {
  IsBase64,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  STATEMENT_DATE_ORDERS,
  STATEMENT_DECIMALS,
  STATEMENT_DELIMITERS,
  type StatementTemplate,
} from '@badlen/shared';
import { says, saysLimit } from '../common/dto-message';

/**
 * One transaction as `commit` takes it.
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

/** The rightmost column a template may name; a real statement has a few dozen at most. */
export const STATEMENT_COLUMN_MAX = 255;

/** How a CSV's columns map onto an operation; `StatementTemplate` in @badlen/shared. */
export class StatementTemplateDto implements StatementTemplate {
  @IsIn(STATEMENT_DELIMITERS, saysLimit('statement.delimiterUnknown'))
  delimiter!: StatementTemplate['delimiter'];

  @IsBoolean(says('statement.headerNotBoolean')) header!: boolean;
  @IsInt(says('statement.columnNotIndex'))
  @Min(0, saysLimit('statement.columnTooSmall'))
  @Max(STATEMENT_COLUMN_MAX, saysLimit('statement.columnTooLarge'))
  date!: number;

  @IsInt(says('statement.columnNotIndex'))
  @Min(0, saysLimit('statement.columnTooSmall'))
  @Max(STATEMENT_COLUMN_MAX, saysLimit('statement.columnTooLarge'))
  label!: number;

  @IsOptional()
  @IsInt(says('statement.columnNotIndex'))
  @Min(0, saysLimit('statement.columnTooSmall'))
  @Max(STATEMENT_COLUMN_MAX, saysLimit('statement.columnTooLarge'))
  amount!: number | null;

  @IsOptional()
  @IsInt(says('statement.columnNotIndex'))
  @Min(0, saysLimit('statement.columnTooSmall'))
  @Max(STATEMENT_COLUMN_MAX, saysLimit('statement.columnTooLarge'))
  debit!: number | null;

  @IsOptional()
  @IsInt(says('statement.columnNotIndex'))
  @Min(0, saysLimit('statement.columnTooSmall'))
  @Max(STATEMENT_COLUMN_MAX, saysLimit('statement.columnTooLarge'))
  credit!: number | null;

  @IsOptional()
  @IsInt(says('statement.columnNotIndex'))
  @Min(0, saysLimit('statement.columnTooSmall'))
  @Max(STATEMENT_COLUMN_MAX, saysLimit('statement.columnTooLarge'))
  fee?: number | null;

  @IsOptional()
  @IsInt(says('statement.columnNotIndex'))
  @Min(0, saysLimit('statement.columnTooSmall'))
  @Max(STATEMENT_COLUMN_MAX, saysLimit('statement.columnTooLarge'))
  state?: number | null;

  @IsIn(STATEMENT_DATE_ORDERS, saysLimit('statement.dateOrderUnknown'))
  dateOrder!: StatementTemplate['dateOrder'];

  @IsIn(STATEMENT_DECIMALS, saysLimit('statement.decimalUnknown'))
  decimal!: StatementTemplate['decimal'];
}

/** A statement file as the import screen sends it, read the same way by the preview and the import. */
export class StatementDto {
  @IsString(says('import.accountIdNotText')) accountId!: string;

  // Its size is held to STATEMENT_MAX_BYTES once decoded, by the service.
  @IsBase64({}, says('statement.fileNotBase64')) file!: string;

  /** Absent: the one this account last imported with, or a guess from the file. */
  @IsOptional()
  @ValidateNested(says('statement.templateNotObject'))
  @Type(() => StatementTemplateDto)
  template?: StatementTemplateDto;

  /** A QIF's date order, when the reader settles what the file leaves open. */
  @IsOptional()
  @IsIn(STATEMENT_DATE_ORDERS, saysLimit('statement.dateOrderUnknown'))
  dateOrder?: StatementTemplate['dateOrder'];
}
