import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { MOVEMENTS_MAX_PAGE_SIZE } from '@badlen/shared';
import { says, saysLimit } from '../common/dto-message';

/**
 * What `GET /movements` accepts: which accounts, and how much history.
 *
 * The perimeter is a list of accounts and not one account, because that is the question
 * being asked: a category is several accounts, and the reader looking at one wants the
 * movements of the category and not five lists side by side. It arrives comma-joined
 * rather than as a repeated key, so the address stays one readable pair.
 *
 * The ceiling is on the request as well as on the class: a caller asking for everything
 * gets a page, and the answer says how many movements it was cut from.
 */
export class ListMovementsQueryDto {
  /**
   * The account ids of the perimeter, comma-joined. Absent means an empty perimeter and
   * an empty answer: a reader who owns no account of the kind asked about has no
   * movements, and inventing "all accounts" here would answer a question nobody asked.
   */
  @IsOptional()
  @IsString(says('movement.accountsNotText'))
  @MaxLength(4000, saysLimit('movement.accountsTooLong'))
  accounts?: string;

  // Arrives as a string on the URL, so the conversion is declared: the global pipe does
  // not enable implicit coercion.
  @IsOptional()
  @Type(() => Number)
  @IsInt(says('movement.limitNotInteger'))
  @Min(1, saysLimit('movement.limitTooSmall'))
  @Max(MOVEMENTS_MAX_PAGE_SIZE, saysLimit('movement.limitTooLarge'))
  limit?: number;
}

/**
 * The ids a perimeter names, cleaned.
 *
 * Total rather than partial, like every other codec this app reads an address through:
 * blanks left by a trailing comma are dropped, duplicates collapse -- a repeated id would
 * otherwise cost a second `IN` entry for nothing -- and the count is capped, so a
 * hand-edited address cannot hand the database a thousand-entry `IN`.
 */
export function perimeterIds(accounts: string | undefined): string[] {
  if (!accounts) return [];
  return [...new Set(accounts.split(',').map((id) => id.trim()))]
    .filter((id) => id !== '')
    .slice(0, MAX_PERIMETER_ACCOUNTS);
}

/**
 * How many accounts one perimeter may name. Well above the widest category any reader
 * has, and low enough that the `IN` behind it stays a query rather than a scan.
 */
export const MAX_PERIMETER_ACCOUNTS = 200;
