import { applyDecorators } from '@nestjs/common';
import {
  IsEmail,
  IsOptional,
  IsString,
  MinLength,
  MaxLength,
  Matches,
  IsBoolean,
  IsIn,
  IsInt,
  IsArray,
  ArrayMaxSize,
  ArrayMinSize,
  Min,
  Max,
} from 'class-validator';
import {
  BENCHMARK_KEYS,
  GRADIENTS,
  TIME_WINDOWS,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  AVATAR_ICONS,
  AVATAR_COLORS,
} from '@badlen/shared';
import { says, saysAbout, saysLimit } from '../common/dto-message';
import { ClearableDecimalString, POSITIVE_AMOUNT } from '../common/decimal-input';

/** The password policy wherever one is chosen (sign-up, change, reset); figures in `packages/shared/src/password.ts`. */
function IsChosenPassword(): PropertyDecorator {
  return applyDecorators(
    IsString(says('auth.passwordNotText')),
    MinLength(PASSWORD_MIN_LENGTH, saysLimit('auth.passwordTooShort')),
    MaxLength(PASSWORD_MAX_LENGTH, saysLimit('auth.passwordTooLong')),
  );
}

/**
 * A password given as proof rather than chosen. No floor: older accounts and the demo's
 * still verify. The ceiling keeps argon2 from hashing a 25 MB body for an unauthenticated caller.
 */
export function IsPasswordProof(): PropertyDecorator {
  return applyDecorators(
    IsString(says('auth.passwordNotText')),
    MaxLength(PASSWORD_MAX_LENGTH, saysLimit('auth.passwordTooLong')),
  );
}

// A constant because the refusal quotes the figure; six is the Key URI default every app applies.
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

  @IsChosenPassword()
  password!: string;
}

export class LoginDto {
  @IsString(says('auth.identifierNotText'))
  identifier!: string; // email or username

  @IsPasswordProof()
  password!: string;

  // Required only when the account has 2FA enabled.
  @IsOptional()
  @IsString(says('auth.codeNotText'))
  @Matches(TOTP_CODE, saysAbout('auth.codeFormat', String(TOTP_CODE_DIGITS)))
  code?: string;

  // An alternative to `code`, like "abcd-2345"; dashes and case are normalized server side.
  @IsOptional()
  @IsString(says('auth.recoveryCodeNotText'))
  @MaxLength(64, saysLimit('auth.recoveryCodeTooLong'))
  recoveryCode?: string;

  // "Remember me", true by default: a persistent refresh cookie rather than a session one.
  @IsOptional()
  @IsBoolean(says('auth.rememberMeNotBoolean'))
  rememberMe?: boolean;
}

export class TotpCodeDto {
  @IsString(says('auth.codeNotText'))
  @Matches(TOTP_CODE, saysAbout('auth.codeFormat', String(TOTP_CODE_DIGITS)))
  code!: string;
}

/** Turning 2FA on asks for the password too: a session alone could otherwise lock its owner out. */
export class EnableTotpDto extends TotpCodeDto {
  @IsPasswordProof()
  password!: string;
}

/**
 * A code or a password, both optional as a shape, not a permission: `AuthService.disableTotp`
 * decides which is required from the stored secret, which a decorator cannot see.
 */
export class DisableTotpDto {
  @IsOptional()
  @IsString(says('auth.codeNotText'))
  @Matches(TOTP_CODE, saysAbout('auth.codeFormat', String(TOTP_CODE_DIGITS)))
  code?: string;

  // Only ever looked at when the stored secret cannot be decrypted.
  @IsOptional()
  @IsPasswordProof()
  password?: string;
}

/**
 * The second factor an irreversible act takes beside the password. Both optional: the
 * requirement lives in `requireSecondFactor`, which can read `totpEnabled`.
 */
export class SecondFactorDto {
  @IsOptional()
  @IsString(says('auth.codeNotText'))
  @Matches(TOTP_CODE, saysAbout('auth.codeFormat', String(TOTP_CODE_DIGITS)))
  code?: string;

  @IsOptional()
  @IsString(says('auth.recoveryCodeNotText'))
  @MaxLength(64, saysLimit('auth.recoveryCodeTooLong'))
  recoveryCode?: string;
}

export class DeleteAccountDto extends SecondFactorDto {
  @IsPasswordProof()
  password!: string;
}

export class UpdateProfileDto extends SecondFactorDto {
  @IsOptional()
  @IsEmail({}, says('auth.emailInvalid'))
  email?: string;

  // Asked for only when `email` changes; the service decides, from the stored address.
  @IsOptional()
  @IsString(says('auth.currentPasswordNotText'))
  @MaxLength(PASSWORD_MAX_LENGTH, saysLimit('auth.passwordTooLong'))
  currentPassword?: string;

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

  // null puts the initial back.
  @IsOptional()
  @IsIn(AVATAR_ICONS, saysLimit('auth.avatarIconUnknown'))
  avatarIcon?: string | null;

  @IsOptional()
  @IsIn(AVATAR_COLORS, saysLimit('auth.avatarColorUnknown'))
  avatarColor?: string | null;
}

export class ChangePasswordDto extends SecondFactorDto {
  @IsString(says('auth.currentPasswordNotText'))
  @MaxLength(PASSWORD_MAX_LENGTH, saysLimit('auth.passwordTooLong'))
  currentPassword!: string;

  @IsChosenPassword()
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

  @IsChosenPassword()
  password!: string;
}

export class ConfirmEmailDto {
  @IsString(says('auth.resetTokenNotText'))
  @MaxLength(200, saysLimit('auth.resetTokenTooLong'))
  token!: string;
}

/**
 * Display preferences, bounded because the column is JSON. `skin` is only pattern-checked:
 * the palette catalogue lives in the web app, which falls back on an unknown id.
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

  @IsOptional()
  @IsIn(['theme', 'protan', 'deutan', 'tritan'], saysLimit('preferences.colorVisionUnknown'))
  colorVision?: string;

  @IsOptional()
  @IsIn(GRADIENTS as readonly string[], saysLimit('preferences.gradientUnknown'))
  gradient?: string;

  @IsOptional() @IsIn(['fr', 'en'], saysLimit('preferences.langUnknown')) lang?: string;

  @IsOptional()
  @IsIn(TIME_WINDOWS as readonly string[], saysLimit('preferences.windowUnknown'))
  window?: string;

  @IsOptional()
  @IsIn(['locale', 'dmy', 'iso'], saysLimit('preferences.dateFormatUnknown'))
  dateFormat?: string;

  @IsOptional()
  @IsArray(says('preferences.hiddenTilesNotArray'))
  @ArrayMaxSize(64, saysLimit('preferences.hiddenTilesTooMany'))
  @IsString(says('preferences.hiddenTileNotText', { each: true }))
  @MaxLength(64, saysLimit('preferences.hiddenTileTooLong', { each: true }))
  hiddenTiles?: string[];

  // By key (`account:<id>:opened`); a key whose record is gone matches nothing.
  @IsOptional()
  @IsArray(says('preferences.hiddenTimelineNotArray'))
  @ArrayMaxSize(500, saysLimit('preferences.hiddenTimelineTooMany'))
  @IsString(says('preferences.hiddenTimelineKeyNotText', { each: true }))
  @MaxLength(80, saysLimit('preferences.hiddenTimelineKeyTooLong', { each: true }))
  hiddenTimeline?: string[];

  // The transaction ids the reader turned down as timeline suggestions.
  @IsOptional()
  @IsArray(says('preferences.dismissedSuggestionsNotArray'))
  @ArrayMaxSize(500, saysLimit('preferences.dismissedSuggestionsTooMany'))
  @IsString(says('preferences.dismissedSuggestionNotText', { each: true }))
  @MaxLength(80, saysLimit('preferences.dismissedSuggestionTooLong', { each: true }))
  dismissedSuggestions?: string[];

  // The recurring-expense labels the reader said are not recurring.
  @IsOptional()
  @IsArray(says('preferences.dismissedRecurringNotArray'))
  @ArrayMaxSize(500, saysLimit('preferences.dismissedRecurringTooMany'))
  @IsString(says('preferences.dismissedRecurringNotText', { each: true }))
  @MaxLength(200, saysLimit('preferences.dismissedRecurringTooLong', { each: true }))
  dismissedRecurring?: string[];

  @IsOptional()
  @IsBoolean(says('preferences.sidebarCollapsedNotBoolean'))
  sidebarCollapsed?: boolean;

  @IsOptional()
  @IsBoolean(says('preferences.amountsHiddenNotBoolean'))
  amountsHidden?: boolean;

  /** The reader's own net-worth milestone on /projections; the empty string clears it. */
  @IsOptional()
  @ClearableDecimalString(POSITIVE_AMOUNT)
  customMilestone?: string;

  /** The index /performance compares against; a closed list, since the server fetches its series. */
  @IsOptional()
  @IsIn(BENCHMARK_KEYS as readonly string[], saysLimit('preferences.benchmarkUnknown'))
  benchmark?: string;

  /** The wealth curve's share of the overview's top row, in percent; `OverviewSplit` clamps the usable range. */
  @IsOptional()
  @IsInt(says('preferences.overviewSplitNotWhole'))
  @Min(10, saysLimit('preferences.overviewSplitTooSmall'))
  @Max(90, saysLimit('preferences.overviewSplitTooLarge'))
  overviewSplit?: number;

  /** Where the two rules of the three-card row sit, in percent; bounded as above. */
  @IsOptional()
  @ArrayMinSize(2, saysLimit('preferences.overviewSplitWideNotPair'))
  @ArrayMaxSize(2, saysLimit('preferences.overviewSplitWideNotPair'))
  @IsInt(says('preferences.overviewSplitWideNotWhole', { each: true }))
  @Min(10, saysLimit('preferences.overviewSplitWideTooSmall', { each: true }))
  @Max(90, saysLimit('preferences.overviewSplitWideTooLarge', { each: true }))
  overviewSplitWide?: number[];
  /** The newest What's new entry the reader has opened or turned away: a version number. */
  @IsOptional()
  @IsString(says('preferences.whatsNewSeenNotText'))
  @MaxLength(32, saysLimit('preferences.whatsNewSeenTooLong'))
  @Matches(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/, says('preferences.whatsNewSeenFormat'))
  whatsNewSeen?: string;
}
