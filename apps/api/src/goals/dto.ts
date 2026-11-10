import {
  ArrayMaxSize,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { CONTRIBUTION_FREQUENCIES, type ContributionFrequency } from '@badlen/shared';
import { DecimalString, POSITIVE_AMOUNT } from '../common/decimal-input';
import { says, saysLimit } from '../common/dto-message';

/**
 * How many accounts one goal may name. Not a storage bound: it is the number past
 * which the list stops being readable on the card that shows it, and a reader who
 * genuinely funds a holiday from twelve accounts has a different problem.
 */
const MAX_LINKED_ACCOUNTS = 12;

/**
 * How many accounts the cushion may name. One, and this one is a rule rather than a
 * readability bound: a reserve split across four accounts is the same reserve, held in
 * a way nobody can check at a glance, and the form that fills it offers a single choice.
 * The column stays a list, shared with the goals, and this is what keeps it to one.
 */
const CUSHION_ACCOUNTS = 1;

/**
 * The safety cushion, stated the only way the reader ever states it: what a month of
 * living costs, and how many of those months to hold. The target is the product, so
 * it is not a field here; the service computes and stores it.
 *
 * The slider that fills `monthsCovered` runs 0 to 12, and 0 is accepted rather than
 * floored at 1: a reader dragging to zero is saying "I hold nothing", which the app
 * answers with the warning band, and refusing to record it would only hide it.
 */
export class CushionDto {
  @DecimalString(POSITIVE_AMOUNT)
  monthlyExpenses!: string;

  @IsInt(says('goal.monthsNotNumber'))
  @Min(0, saysLimit('goal.monthsTooSmall'))
  @Max(12, saysLimit('goal.monthsTooMany'))
  monthsCovered!: number;

  @IsOptional()
  @IsString({ ...says('goal.accountIdsNotText'), each: true })
  @ArrayMaxSize(CUSHION_ACCOUNTS, saysLimit('goal.cushionOneAccount'))
  accountIds?: string[];
}

/** A one-off project: a name, a mark, a target, and optionally when and how. */
export class CreateGoalDto {
  @IsString(says('goal.nameNotText'))
  @MinLength(1, saysLimit('goal.nameTooShort'))
  @MaxLength(80, saysLimit('goal.nameTooLong'))
  name!: string;

  @IsOptional()
  @IsString(says('goal.iconNotText'))
  @MaxLength(40, saysLimit('goal.iconTooLong'))
  icon?: string;

  @DecimalString(POSITIVE_AMOUNT)
  targetAmount!: string;

  // One month to three hundred and sixty, which is the thirty years the annual half of
  // the horizon control reaches. Absent means the reader did not date it.
  @IsOptional()
  @IsInt(says('goal.horizonNotNumber'))
  @Min(1, saysLimit('goal.horizonTooSmall'))
  @Max(360, saysLimit('goal.horizonTooMany'))
  horizonMonths?: number;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  contributionAmount?: string;

  @IsOptional()
  @IsIn(CONTRIBUTION_FREQUENCIES, saysLimit('goal.unknownFrequency'))
  contributionFrequency?: ContributionFrequency;

  @IsOptional()
  @IsString({ ...says('goal.accountIdsNotText'), each: true })
  @ArrayMaxSize(MAX_LINKED_ACCOUNTS, saysLimit('goal.tooManyAccounts'))
  accountIds?: string[];
}

/**
 * The same fields, all optional, for a correction.
 *
 * `null` on the four clearable ones is how a reader takes something back: clearing the
 * mark, the horizon or the contribution is a thing they will want, and a field left out
 * has to keep meaning "leave it alone" for a patch that only moves the name. The service
 * tells the two apart on the value rather than on the key, since the global pipe
 * transforms and every field below exists on the instance either way.
 */
export class PatchGoalDto {
  @ValidateIf((o: PatchGoalDto) => o.name !== undefined)
  @IsString(says('goal.nameNotText'))
  @MinLength(1, saysLimit('goal.nameTooShort'))
  @MaxLength(80, saysLimit('goal.nameTooLong'))
  name?: string;

  @IsOptional()
  @IsString(says('goal.iconNotText'))
  @MaxLength(40, saysLimit('goal.iconTooLong'))
  icon?: string | null;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  targetAmount?: string;

  @IsOptional()
  @IsInt(says('goal.horizonNotNumber'))
  @Min(1, saysLimit('goal.horizonTooSmall'))
  @Max(360, saysLimit('goal.horizonTooMany'))
  horizonMonths?: number | null;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  contributionAmount?: string | null;

  @IsOptional()
  @IsIn(CONTRIBUTION_FREQUENCIES, saysLimit('goal.unknownFrequency'))
  contributionFrequency?: ContributionFrequency | null;

  @IsOptional()
  @IsString({ ...says('goal.accountIdsNotText'), each: true })
  @ArrayMaxSize(MAX_LINKED_ACCOUNTS, saysLimit('goal.tooManyAccounts'))
  accountIds?: string[];
}
