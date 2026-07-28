import {
  IsEmail,
  IsOptional,
  IsString,
  MinLength,
  MaxLength,
  Matches,
  IsBoolean,
} from 'class-validator';

export class RegisterDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(32)
  @Matches(/^[a-zA-Z0-9_.-]+$/, { message: 'username: letters, digits, . _ - only' })
  username!: string;

  @IsString()
  @MinLength(10, { message: 'password must be at least 10 characters' })
  @MaxLength(200)
  password!: string;
}

export class LoginDto {
  @IsString()
  identifier!: string; // email or username

  @IsString()
  password!: string;

  // Optional TOTP code, required only when the account has 2FA enabled.
  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/, { message: 'code: 6 digits' })
  code?: string;

  // Optional recovery (backup) code, an alternative to the TOTP code when 2FA is on.
  // Format like "abcd-2345"; dashes and case are normalized server side.
  @IsOptional()
  @IsString()
  @MaxLength(64)
  recoveryCode?: string;

  // "Remember me": when true (default), the refresh cookie is persistent (survives
  // browser restarts); when false it is a session cookie cleared on browser close.
  @IsOptional()
  @IsBoolean()
  rememberMe?: boolean;
}

// A standalone 6-digit TOTP code, used to enable/disable 2FA.
export class TotpCodeDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: 'code: 6 digits' })
  code!: string;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(32)
  @Matches(/^[a-zA-Z0-9_.-]+$/, { message: 'username: letters, digits, . _ - only' })
  username?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  firstName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  lastName?: string;
}

export class DeleteAccountDto {
  @IsString()
  password!: string;
}

export class ChangePasswordDto {
  @IsString()
  currentPassword!: string;

  @IsString()
  @MinLength(10, { message: 'password must be at least 10 characters' })
  @MaxLength(200)
  newPassword!: string;
}

export class ForgotPasswordDto {
  @IsString()
  @MaxLength(200)
  identifier!: string; // email or username
}

export class ResetPasswordDto {
  @IsString()
  @MaxLength(200)
  token!: string;

  @IsString()
  @MinLength(10, { message: 'password must be at least 10 characters' })
  @MaxLength(200)
  password!: string;
}
