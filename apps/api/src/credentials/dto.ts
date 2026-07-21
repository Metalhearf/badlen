import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class SetCredentialDto {
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  value!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  label?: string;
}
