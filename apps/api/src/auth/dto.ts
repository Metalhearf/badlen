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
  TIME_WINDOWS,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  AVATAR_ICONS,
  AVATAR_COLORS,
} from '@badlen/shared';
import { says, saysAbout, saysLimit } from '../common/dto-message';
import { ClearableDecimalString, POSITIVE_AMOUNT } from '../common/decimal-input';

/**
 * The password policy as a decorator, applied wherever one is chosen: sign-up, the
 * change card, the reset form. Written once because the rule the reader is told before
 * they type has to be the rule all three enforce; `packages/shared/src/password.ts`
 * holds the two figures and the reasoning behind them.
 *
 * Composed rather than a bare pair of decorators so that adding a rule lands in one
 * place and on all three screens at once. The rule this policy is still missing is a
 * blocklist of breached passwords.
 */
function IsChosenPassword(): PropertyDecorator {
  return applyDecorators(
    IsString(says('auth.passwordNotText')),
    MinLength(PASSWORD_MIN_LENGTH, saysLimit('auth.passwordTooShort')),
    MaxLength(PASSWORD_MAX_LENGTH, saysLimit('auth.passwordTooLong')),
  );
}

/**
 * The same ceiling, and deliberately no floor, wherever a password arrives as proof of
 * who is asking rather than as a choice: sign-in, deleting the account, and turning 2FA
 * off when the stored secret no longer decrypts.
 *
 * No floor, because these routes read a password that already exists. Accounts made
 * under the older ten-character rule are still perfectly good, and the demo account's
 * is four characters; a minimum here would lock them all out of an application whose
 * stored hash still verifies. The ceiling is the opposite case and belongs on every one
 * of them: without it the body parser's 25 MB is the real bound, and argon2 spends
 * ~700 ms on such a body against ~300 ms on a legitimate one, twice the cost of a
 * sign-in attempt and charged to an unauthenticated caller. Refused here, argon2 never
 * runs.
 */
export function IsPasswordProof(): PropertyDecorator {
  return applyDecorators(
    IsString(says('auth.passwordNotText')),
    MaxLength(PASSWORD_MAX_LENGTH, saysLimit('auth.passwordTooLong')),
  );
}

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

  @IsChosenPassword()
  password!: string;
}

export class LoginDto {
  @IsString(says('auth.identifierNotText'))
  identifier!: string; // email or username

  @IsPasswordProof()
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

/** Turning 2FA on asks for the password too: a session alone could otherwise lock its owner out. */
export class EnableTotpDto extends TotpCodeDto {
  @IsPasswordProof()
  password!: string;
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
  @IsPasswordProof()
  password?: string;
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

export class ChangePasswordDto {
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

  @IsOptional()
  @IsIn(['theme', 'protan', 'deutan', 'tritan'], saysLimit('preferences.colorVisionUnknown'))
  colorVision?: string;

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

  // The derived timeline items the reader hid, by key (`account:<id>:opened`). A key whose
  // record is gone simply matches nothing.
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

  /**
   * The net-worth milestone the reader set for themselves, on /projections. A decimal
   * string like every other amount this API takes, so the figure reaches the column with
   * the digits it was typed with; the empty string clears it and the ladder goes back to
   * its defaults.
   */
  @IsOptional()
  @ClearableDecimalString(POSITIVE_AMOUNT)
  customMilestone?: string;

  /**
   * The reference index /performance draws the reader's curve against. A key from a closed
   * list, checked here rather than pattern-matched like `skin`: this list is the server's
   * own, since it is the server that turns a key into the price series it fetches.
   */
  @IsOptional()
  @IsIn(BENCHMARK_KEYS as readonly string[], saysLimit('preferences.benchmarkUnknown'))
  benchmark?: string;

  /**
   * How much of the overview's top row the wealth curve takes, in percent.
   *
   * Bounded here to a percentage that still leaves two panels, and not to the range the
   * reader can actually reach: which widths stay usable is a measurement of the two cards,
   * which live in the web app, the way the palette catalogue does. `OverviewSplit` holds
   * that range and clamps what it reads, so the two can move apart without either of them
   * serving a layout nobody can use.
   */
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
}
