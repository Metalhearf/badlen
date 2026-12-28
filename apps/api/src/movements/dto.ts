import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import {
  MOVEMENTS_MAX_PAGE_SIZE,
  TRANSACTION_DIRECTIONS,
  TRANSACTION_SEARCH_MAX_LENGTH,
  type TransactionDirection,
} from '@badlen/shared';
import { RealDay } from '../common/day-input';
import { says, saysLimit } from '../common/dto-message';

/**
 * What `GET /movements` accepts: a perimeter of accounts, comma-joined (a category is
 * several accounts), a page size, and the same search and filters as `GET /transactions`;
 * the answer says how many movements matched. Orders and balance steps carry no category,
 * so a category filter or a text search leaves out what it cannot say anything about.
 */
export class ListMovementsQueryDto {
  /** The account ids, comma-joined. Absent means an empty perimeter, never "all accounts". */
  @IsOptional()
  @IsString(says('movement.accountsNotText'))
  @MaxLength(4000, saysLimit('movement.accountsTooLong'))
  accounts?: string;

  // The global pipe does not enable implicit coercion.
  @IsOptional()
  @Type(() => Number)
  @IsInt(says('movement.limitNotInteger'))
  @Min(1, saysLimit('movement.limitTooSmall'))
  @Max(MOVEMENTS_MAX_PAGE_SIZE, saysLimit('movement.limitTooLarge'))
  limit?: number;

  @IsOptional()
  @IsString(says('transaction.searchNotText'))
  @MaxLength(TRANSACTION_SEARCH_MAX_LENGTH, saysLimit('transaction.searchTooLong'))
  q?: string;

  @IsOptional()
  @IsString(says('transaction.categoryIdNotText'))
  categoryId?: string;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean(says('transaction.uncategorizedNotBoolean'))
  uncategorized?: boolean;

  @IsOptional()
  @RealDay('period.fromFormat')
  from?: string;

  @IsOptional()
  @RealDay('period.toFormat')
  to?: string;

  /** Money in or out: a purchase is money placed (out) and a sale money back (in). */
  @IsOptional()
  @IsIn(TRANSACTION_DIRECTIONS, saysLimit('transaction.directionUnknown'))
  direction?: TransactionDirection;
}

/**
 * The ids a perimeter names: blanks dropped, duplicates collapsed, and capped so a
 * hand-edited address cannot hand the database a thousand-entry `IN`.
 */
export function perimeterIds(accounts: string | undefined): string[] {
  if (!accounts) return [];
  return [...new Set(accounts.split(',').map((id) => id.trim()))]
    .filter((id) => id !== '')
    .slice(0, MAX_PERIMETER_ACCOUNTS);
}

/** Well above the widest category any reader has. */
export const MAX_PERIMETER_ACCOUNTS = 200;
