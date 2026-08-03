import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { says, saysLimit } from '../common/dto-message';

export class SetCredentialDto {
  @IsString(says('credential.valueNotText'))
  @MinLength(1, saysLimit('credential.valueTooShort'))
  @MaxLength(500, saysLimit('credential.valueTooLong'))
  value!: string;

  @IsOptional()
  @IsString(says('credential.labelNotText'))
  @MaxLength(80, saysLimit('credential.labelTooLong'))
  label?: string;
}
