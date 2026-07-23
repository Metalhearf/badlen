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
}
