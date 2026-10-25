import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { MOVEMENTS_MAX_PAGE_SIZE } from '@badlen/shared';
import { says, saysLimit } from '../common/dto-message';

/**
 * What `GET /movements` accepts: a perimeter of accounts, comma-joined (a category is
 * several accounts), and a page size; the answer says how many movements it was cut from.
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
