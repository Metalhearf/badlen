import {
  IsEmail,
  IsOptional,
  IsString,
  MinLength,
  MaxLength,
  Matches,
  IsBoolean,
  IsIn,
  IsArray,
  ArrayMaxSize,
} from 'class-validator';
import { TIME_WINDOWS } from '@badlen/shared';
import { msg } from '../common/errors';

/**
 * A schema refusal in the reader's language.
 *
 * class-validator renders its own message in English, and these are the checks a
 * person meets on the sign-up and password screens, before they are a user and
 * before any other translation reaches them. The option takes a function, and
 * class-validator calls it while the request is being served, so `msg()` reads
 * the locale the middleware resolved. A plain string would be frozen at import
 * time, in whatever language the file was written in.
 */
const says = (key: Parameters<typeof msg>[0]) => ({ message: () => msg(key) });

export class RegisterDto {
  @IsEmail({}, says('auth.emailInvalid'))
  email!: string;

  @IsString()
  @MinLength(3, says('auth.usernameTooShort'))
  @MaxLength(32, says('auth.usernameTooLong'))
  @Matches(/^[a-zA-Z0-9_.-]+$/, says('auth.usernameFormat'))
  username!: string;

  @IsString()
  @MinLength(10, says('auth.passwordTooShort'))
  @MaxLength(200, says('auth.passwordTooLong'))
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
  @Matches(/^\d{6}$/, says('auth.codeFormat'))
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
  @Matches(/^\d{6}$/, says('auth.codeFormat'))
  code!: string;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsEmail({}, says('auth.emailInvalid'))
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(3, says('auth.usernameTooShort'))
  @MaxLength(32, says('auth.usernameTooLong'))
  @Matches(/^[a-zA-Z0-9_.-]+$/, says('auth.usernameFormat'))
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

/**
 * The two fields an irreversible act accepts beside the password, and the shape both
 * `DELETE /auth/me` and `DELETE /data/financial` take: the same act deserves the same
 * proof, so the schema is written once and extended rather than copied.
 *
 * Both optional, always. An account without 2FA sends neither and is asked for neither;
 * the requirement lives in `requireSecondFactor`, where it can read `totpEnabled`, and
 * not in a decorator that cannot.
 */
export class SecondFactorDto {
  // The authenticator code. Same six digits, same message as the sign-in screen.
  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/, says('auth.codeFormat'))
  code?: string;

  // The one-time recovery code, for the reader whose phone is gone. Format like
  // "abcd-2345"; dashes and case are normalized server side.
  @IsOptional()
  @IsString()
  @MaxLength(64)
  recoveryCode?: string;
}

export class DeleteAccountDto extends SecondFactorDto {
  @IsString()
  password!: string;
}

export class ChangePasswordDto {
  @IsString()
  currentPassword!: string;

  @IsString()
  @MinLength(10, says('auth.passwordTooShort'))
  @MaxLength(200, says('auth.passwordTooLong'))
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
  @MinLength(10, says('auth.passwordTooShort'))
  @MaxLength(200, says('auth.passwordTooLong'))
  password!: string;
}

/**
 * Display preferences, one PATCH per change. Bounded rather than trusted: the column is
 * JSON, so without these the endpoint would accept any shape a caller invented and every
 * reader downstream would have to defend itself.
 *
 * `skin` is only pattern-checked, not matched against a list: the palette catalogue lives
 * in the web app and the server has no business knowing it. ThemeProvider already falls
 * back to the default for an id it does not recognise, which is the right place for that
 * decision.
 */
export class UpdatePreferencesDto {
  @IsOptional() @IsString() @MaxLength(32) @Matches(/^[a-z0-9-]+$/) skin?: string;
  @IsOptional() @IsIn(['light', 'dark', 'system']) themeMode?: string;
  @IsOptional() @IsIn(['fr', 'en']) lang?: string;
  @IsOptional() @IsIn(TIME_WINDOWS as readonly string[]) window?: string;
  @IsOptional() @IsIn(['locale', 'dmy', 'iso']) dateFormat?: string;
  // One entry per tile the reader hid; the grid has a dozen, so the cap is slack but
  // finite rather than an open door onto the column.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(64)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  hiddenTiles?: string[];
  @IsOptional() @IsBoolean() sidebarCollapsed?: boolean;
  @IsOptional() @IsBoolean() amountsHidden?: boolean;
}
