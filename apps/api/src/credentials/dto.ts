import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { says, saysLimit } from '../common/dto-message';

export class SetCredentialDto {
  @IsString(says('credential.valueNotText'))
  @MinLength(1, saysLimit('credential.valueTooShort'))
  // A 4096-bit RSA key in PEM is some 3 300 characters.
  @MaxLength(4096, saysLimit('credential.valueTooLong'))
  value!: string;

  @IsOptional()
  @IsString(says('credential.labelNotText'))
  @MaxLength(80, saysLimit('credential.labelTooLong'))
  label?: string;
}
