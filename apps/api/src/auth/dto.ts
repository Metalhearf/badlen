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
import { says, saysAbout, saysLimit } from '../common/dto-message';

/**
 * How many digits an authenticator code carries, and the pattern built from it.
 *
 * A constant rather than a literal in three regexes, because the refusal quotes the
 * figure: `saysLimit` cannot read it out of a pattern, so the sentence takes it from
 * here and the pattern is generated from the same place. Six is the Key URI default
 * every authenticator app applies, and `totp.ts` leaves it unstated for that reason.
 */
const TOTP_CODE_DIGITS = 6;
const TOTP_CODE = new RegExp(`^\\d{${TOTP_CODE_DIGITS}}$`);

export class RegisterDto {
  @IsEmail({}, says('auth.emailInvalid'))
  email!: string;

  @IsString(says('auth.usernameNotText'))
  @MinLength(3, saysLimit('auth.usernameTooShort'))
  @MaxLength(32, saysLimit('auth.usernameTooLong'))
  @Matches(/^[a-zA-Z0-9_.-]+$/, says('auth.usernameFormat'))
  username!: string;

  @IsString(says('auth.passwordNotText'))
  @MinLength(10, saysLimit('auth.passwordTooShort'))
  @MaxLength(200, saysLimit('auth.passwordTooLong'))
  password!: string;
}

export class LoginDto {
  @IsString(says('auth.identifierNotText'))
  identifier!: string; // email or username

  @IsString(says('auth.passwordNotText'))
  password!: string;

  // Optional TOTP code, required only when the account has 2FA enabled.
  @IsOptional()
  @IsString(says('auth.codeNotText'))
  @Matches(TOTP_CODE, saysAbout('auth.codeFormat', String(TOTP_CODE_DIGITS)))
  code?: string;

  // Optional recovery (backup) code, an alternative to the TOTP code when 2FA is on.
  // Format like "abcd-2345"; dashes and case are normalized server side.
  @IsOptional()
  @IsString(says('auth.recoveryCodeNotText'))
  @MaxLength(64, saysLimit('auth.recoveryCodeTooLong'))
  recoveryCode?: string;

  // "Remember me": when true (default), the refresh cookie is persistent (survives
  // browser restarts); when false it is a session cookie cleared on browser close.
  @IsOptional()
  @IsBoolean(says('auth.rememberMeNotBoolean'))
  rememberMe?: boolean;
}

// A standalone 6-digit TOTP code, used to enable 2FA.
export class TotpCodeDto {
  @IsString(says('auth.codeNotText'))
  @Matches(TOTP_CODE, saysAbout('auth.codeFormat', String(TOTP_CODE_DIGITS)))
  code!: string;
}

/**
 * What turning 2FA off accepts: a code, or a password.
 *
 * Both optional, and that is a shape rather than a permission. Which of the two is
 * required is read by `AuthService.disableTotp` from the stored secret, which is the
 * only thing that knows whether a code can still be checked at all; a decorator here
 * cannot see the row, and making either field mandatory would either lock out the
 * account whose secret no longer decrypts or let a caller pick their own proof.
 */
export class DisableTotpDto {
  @IsOptional()
  @IsString(says('auth.codeNotText'))
  @Matches(TOTP_CODE, saysAbout('auth.codeFormat', String(TOTP_CODE_DIGITS)))
  code?: string;

  // Only ever looked at when the stored secret cannot be decrypted.
  @IsOptional()
  @IsString(says('auth.passwordNotText'))
  @MaxLength(200, saysLimit('auth.passwordTooLong'))
  password?: string;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsEmail({}, says('auth.emailInvalid'))
  email?: string;

  @IsOptional()
  @IsString(says('auth.usernameNotText'))
  @MinLength(3, saysLimit('auth.usernameTooShort'))
  @MaxLength(32, saysLimit('auth.usernameTooLong'))
  @Matches(/^[a-zA-Z0-9_.-]+$/, says('auth.usernameFormat'))
  username?: string;

  @IsOptional()
  @IsString(says('auth.firstNameNotText'))
  @MaxLength(60, saysLimit('auth.firstNameTooLong'))
  firstName?: string;

  @IsOptional()
  @IsString(says('auth.lastNameNotText'))
  @MaxLength(60, saysLimit('auth.lastNameTooLong'))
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
  @IsString(says('auth.codeNotText'))
  @Matches(TOTP_CODE, saysAbout('auth.codeFormat', String(TOTP_CODE_DIGITS)))
  code?: string;

  // The one-time recovery code, for the reader whose phone is gone. Format like
  // "abcd-2345"; dashes and case are normalized server side.
  @IsOptional()
  @IsString(says('auth.recoveryCodeNotText'))
  @MaxLength(64, saysLimit('auth.recoveryCodeTooLong'))
  recoveryCode?: string;
}

export class DeleteAccountDto extends SecondFactorDto {
  @IsString(says('auth.passwordNotText'))
  password!: string;
}

export class ChangePasswordDto {
  @IsString(says('auth.currentPasswordNotText'))
  currentPassword!: string;

  @IsString(says('auth.passwordNotText'))
  @MinLength(10, saysLimit('auth.passwordTooShort'))
  @MaxLength(200, saysLimit('auth.passwordTooLong'))
  newPassword!: string;
}

export class ForgotPasswordDto {
  @IsString(says('auth.identifierNotText'))
  @MaxLength(200, saysLimit('auth.identifierTooLong'))
  identifier!: string; // email or username
}

export class ResetPasswordDto {
  @IsString(says('auth.resetTokenNotText'))
  @MaxLength(200, saysLimit('auth.resetTokenTooLong'))
  token!: string;

  @IsString(says('auth.passwordNotText'))
  @MinLength(10, saysLimit('auth.passwordTooShort'))
  @MaxLength(200, saysLimit('auth.passwordTooLong'))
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
  @IsOptional()
  @IsString(says('preferences.skinNotText'))
  @MaxLength(32, saysLimit('preferences.skinTooLong'))
  @Matches(/^[a-z0-9-]+$/, says('preferences.skinFormat'))
  skin?: string;

  @IsOptional()
  @IsIn(['light', 'dark', 'system'], saysLimit('preferences.themeModeUnknown'))
  themeMode?: string;

  @IsOptional() @IsIn(['fr', 'en'], saysLimit('preferences.langUnknown')) lang?: string;

  @IsOptional()
  @IsIn(TIME_WINDOWS as readonly string[], saysLimit('preferences.windowUnknown'))
  window?: string;

  @IsOptional()
  @IsIn(['locale', 'dmy', 'iso'], saysLimit('preferences.dateFormatUnknown'))
  dateFormat?: string;

  // One entry per tile the reader hid; the grid has a dozen, so the cap is slack but
  // finite rather than an open door onto the column.
  @IsOptional()
  @IsArray(says('preferences.hiddenTilesNotArray'))
  @ArrayMaxSize(64, saysLimit('preferences.hiddenTilesTooMany'))
  @IsString(says('preferences.hiddenTileNotText', { each: true }))
  @MaxLength(64, saysLimit('preferences.hiddenTileTooLong', { each: true }))
  hiddenTiles?: string[];

  @IsOptional()
  @IsBoolean(says('preferences.sidebarCollapsedNotBoolean'))
  sidebarCollapsed?: boolean;

  @IsOptional()
  @IsBoolean(says('preferences.amountsHiddenNotBoolean'))
  amountsHidden?: boolean;
}
