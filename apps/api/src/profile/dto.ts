import { IsBoolean, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/** Investor-profile questionnaire. All optional; personal, stored as JSON on the user. */
export class SituationDto {
  @IsOptional() @IsString() @MaxLength(10) birthDate?: string;
  @IsOptional() @IsString() @MaxLength(20) pro?: string;
  @IsOptional() @IsBoolean() owner?: boolean;
  @IsOptional() @IsNumber() @Min(0) @Max(20) dependents?: number;
  @IsOptional() @IsNumber() @Min(0) salary?: number;
  @IsOptional() @IsNumber() @Min(0) fixedExpenses?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) taxRate?: number;
  // Months of expenses to hold, when the user would rather set it than have it derived.
  // Floor of 1 rather than 0: zero would read as "no emergency fund is fine", which is
  // not something this app should let a form assert. Ceiling of 24 is past any advice
  // it gives. Absent means the target stays derived.
  @IsOptional() @IsNumber() @Min(1) @Max(24) targetMonthsOverride?: number;
}
