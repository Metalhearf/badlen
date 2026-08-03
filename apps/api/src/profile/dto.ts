import { IsBoolean, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { says, saysLimit } from '../common/dto-message';

/** Investor-profile questionnaire. All optional; personal, stored as JSON on the user. */
export class SituationDto {
  @IsOptional()
  @IsString(says('profile.birthDateNotText'))
  @MaxLength(10, saysLimit('profile.birthDateTooLong'))
  birthDate?: string;

  @IsOptional()
  @IsString(says('profile.proNotText'))
  @MaxLength(20, saysLimit('profile.proTooLong'))
  pro?: string;

  @IsOptional() @IsBoolean(says('profile.ownerNotBoolean')) owner?: boolean;

  @IsOptional()
  @IsNumber({}, says('profile.dependentsNotNumber'))
  @Min(0, saysLimit('profile.dependentsTooSmall'))
  @Max(20, saysLimit('profile.dependentsTooMany'))
  dependents?: number;

  @IsOptional()
  @IsNumber({}, says('profile.salaryNotNumber'))
  @Min(0, saysLimit('profile.salaryTooSmall'))
  salary?: number;

  @IsOptional()
  @IsNumber({}, says('profile.fixedExpensesNotNumber'))
  @Min(0, saysLimit('profile.fixedExpensesTooSmall'))
  fixedExpenses?: number;

  @IsOptional()
  @IsNumber({}, says('profile.taxRateNotNumber'))
  @Min(0, saysLimit('profile.taxRateTooSmall'))
  @Max(100, saysLimit('profile.taxRateTooLarge'))
  taxRate?: number;
  // Months of expenses to hold, when the user would rather set it than have it derived.
  // Floor of 1 rather than 0: zero would read as "no emergency fund is fine", which is
  // not something this app should let a form assert. Ceiling of 24 is past any advice
  // it gives. Absent means the target stays derived.

  @IsOptional()
  @IsNumber({}, says('profile.targetMonthsNotNumber'))
  @Min(1, saysLimit('profile.targetMonthsTooSmall'))
  @Max(24, saysLimit('profile.targetMonthsTooMany'))
  targetMonthsOverride?: number;
}
