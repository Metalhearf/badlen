import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { says, saysLimit } from '../common/dto-message';

/** The whole mail configuration at once: a host from one screen and a password from another is a trap. */
export class SmtpSettingsDto {
  @IsString(says('mail.hostNotText'))
  @MinLength(1, saysLimit('mail.hostTooShort'))
  @MaxLength(255, saysLimit('mail.hostTooLong'))
  host!: string;

  @IsInt(says('mail.portNotWhole'))
  @Min(1, saysLimit('mail.portTooSmall'))
  @Max(65535, saysLimit('mail.portTooLarge'))
  port!: number;

  @IsBoolean(says('mail.secureNotBoolean'))
  secure!: boolean;

  @IsOptional()
  @IsString(says('mail.userNotText'))
  @MaxLength(255, saysLimit('mail.userTooLong'))
  user?: string;

  @IsEmail({}, says('mail.fromInvalid'))
  from!: string;

  @IsOptional()
  @IsString(says('mail.passwordNotText'))
  @MaxLength(500, saysLimit('mail.passwordTooLong'))
  password?: string;
}
