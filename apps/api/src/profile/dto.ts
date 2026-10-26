import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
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

  // The age the reader means to stop working at; the frise dates their retirement with it.
  @IsOptional()
  @IsInt(says('profile.retirementAgeNotNumber'))
  @Min(50, saysLimit('profile.retirementAgeTooSmall'))
  @Max(75, saysLimit('profile.retirementAgeTooLarge'))
  retirementAge?: number;

  // The months of expenses to hold are deliberately absent from this questionnaire.
  // They are the safety cushion's figure, stated on /objectifs and read back onto the
  // profile response from the cushion row, so the form that cannot state it also cannot
  // contradict it. See the field's comment in profile.service.ts.
}
