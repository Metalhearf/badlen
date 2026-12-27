import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  Res,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response, CookieOptions } from 'express';
import type { BlockList } from 'node:net';
import { AuthService, type TokenPair } from './auth.service';
import {
  RegisterDto,
  LoginDto,
  UpdateProfileDto,
  UpdatePreferencesDto,
  ChangePasswordDto,
  EnableTotpDto,
  DisableTotpDto,
  SecondFactorDto,
  DeleteAccountDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  ConfirmEmailDto,
} from './dto';
import { Public, CurrentUser, type AuthUser } from './decorators';
import type { AppConfig } from '../config/configuration';
import { SettingsService, REGISTRATION_KEY } from '../settings/settings.service';
import { msg } from '../common/errors';
import {
  ThrottleAccountRequests,
  ThrottleCredentials,
  trustedRequestIp,
} from '../common/throttling';

const ACCESS_COOKIE = 'access_token';
const REFRESH_COOKIE = 'refresh_token';

/**
 * The address shown on the session list, which exists to spot a sign-in that is not yours,
 * so the client must not be able to choose it. Same trust judgement as the rate limiter,
 * asked of it rather than repeated; with no proxy declared, the connection's own address.
 */
function clientIp(req: Request, hops: number, proxies?: BlockList): string | undefined {
  return trustedRequestIp(req, hops, proxies) || req.ip || req.socket?.remoteAddress || undefined;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly settings: SettingsService,
  ) {}

  /** A missing declaration reads as zero proxies, as in the throttler's guard. */
  private clientIp(req: Request): string | undefined {
    return clientIp(
      req,
      this.config.get('TRUSTED_PROXY_HOPS', { infer: true }) ?? 0,
      this.config.get('TRUSTED_PROXY_ADDRESSES', { infer: true }),
    );
  }

  private registrationEnabled() {
    return this.settings.getBool(
      REGISTRATION_KEY,
      this.config.get('REGISTRATION_ENABLED', { infer: true }),
    );
  }

  // What the login screen reads, e.g. whether sign-up is open.
  @Public()
  @Get('config')
  async authConfig() {
    return {
      registrationEnabled: await this.registrationEnabled(),
    };
  }

  // The online demo's way in (apps/web/src/demo/staticDemo.ts), and the e2e suite's.
  @Public()
  @Post('demo')
  async demoLogin(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!this.config.get('DEMO_SEED_ENABLED', { infer: true })) {
      throw new ForbiddenException(msg('auth.demoDisabled'));
    }
    const user = await this.auth.findDemoUser();
    if (!user) throw new UnauthorizedException(msg('auth.noDemoAccount'));
    // Session cookie (not persistent): the demo should not linger across restarts.
    const tokens = await this.auth.issueTokens(
      user.id,
      req.headers['user-agent'],
      this.clientIp(req),
      false,
    );
    this.setCookies(res, tokens);
    return user;
  }

  @Public()
  @ThrottleAccountRequests()
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!(await this.registrationEnabled())) {
      throw new ForbiddenException(msg('auth.registrationClosed'));
    }
    const user = await this.auth.register(dto);
    const tokens = await this.auth.issueTokens(
      user.id,
      req.headers['user-agent'],
      this.clientIp(req),
    );
    this.setCookies(res, tokens);
    return user;
  }

  // One route checks all three secrets: the password, then the 2FA code or the
  // one-time recovery code, so the strict limit covers the whole sign-in path.
  @Public()
  @ThrottleCredentials()
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const proved = await this.auth.proveLogin(dto);
    const tokens = await this.auth.signIn(
      proved,
      req.headers['user-agent'],
      this.clientIp(req),
      dto.rememberMe !== false,
    );
    this.setCookies(res, tokens);
    return proved.user;
  }

  @Public()
  @Post('refresh')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = (req.cookies as Record<string, string>)?.[REFRESH_COOKIE];
    if (!token) throw new UnauthorizedException(msg('auth.missingRefreshToken'));
    const tokens = await this.auth.rotate(token);
    this.setCookies(res, tokens);
    return { ok: true };
  }

  // Always ok, so no account can be enumerated.
  @Public()
  @ThrottleAccountRequests()
  @Post('forgot-password')
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.auth.requestPasswordReset(dto.identifier);
    return { ok: true };
  }

  // The link mailed to a new address. Public: it may be opened in another browser.
  @Public()
  @ThrottleAccountRequests()
  @Post('confirm-email')
  async confirmEmail(@Body() dto: ConfirmEmailDto) {
    await this.auth.confirmEmail(dto.token);
    return { ok: true };
  }

  @Public()
  @ThrottleAccountRequests()
  @Post('reset-password')
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.auth.resetPassword(dto.token, dto.password);
    return { ok: true };
  }

  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = (req.cookies as Record<string, string>)?.[REFRESH_COOKIE];
    if (token) await this.auth.revoke(token);
    res.clearCookie(ACCESS_COOKIE, this.baseCookie());
    res.clearCookie(REFRESH_COOKIE, this.baseCookie());
    return { ok: true };
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @Get('2fa/status')
  totpStatus(@CurrentUser() user: AuthUser) {
    return this.auth.totpStatus(user.id);
  }

  @Post('2fa/setup')
  setupTotp(@CurrentUser() user: AuthUser) {
    return this.auth.setupTotp(user.id);
  }

  // Authenticated, but still a 6-digit code being checked: same strict limit, so a
  // stolen session cannot sit there and enumerate codes.
  @ThrottleCredentials()
  @Post('2fa/enable')
  async enableTotp(@CurrentUser() user: AuthUser, @Body() dto: EnableTotpDto) {
    // The initial recovery codes, in clear, shown once.
    return this.auth.enableTotp(user.id, dto.code, dto.password);
  }

  // A code, or a password when the stored secret can no longer be decrypted; the service
  // decides which from the row, never from here.
  @ThrottleCredentials()
  @Post('2fa/disable')
  async disableTotp(@CurrentUser() user: AuthUser, @Body() dto: DisableTotpDto) {
    await this.auth.disableTotp(user.id, { code: dto.code, password: dto.password });
    return { ok: true };
  }

  // A fresh set is itself a second factor, so getting one checks a code: same strict limit.
  @ThrottleCredentials()
  @Post('2fa/recovery-codes')
  regenerateRecoveryCodes(@CurrentUser() user: AuthUser, @Body() dto: SecondFactorDto) {
    // Shown once; the previous set is invalidated.
    return this.auth.regenerateRecoveryCodes(user.id, {
      code: dto.code,
      recoveryCode: dto.recoveryCode,
    });
  }

  // A new email address asks for the password and the second factor.
  @ThrottleCredentials()
  @Patch('me')
  updateProfile(@CurrentUser() user: AuthUser, @Body() dto: UpdateProfileDto) {
    return this.auth.updateProfile(user.id, dto);
  }

  // Dropping a change only undoes a request, so the session alone may ask it.
  @Delete('me/pending-email')
  cancelPendingEmail(@CurrentUser() user: AuthUser) {
    return this.auth.cancelPendingEmail(user.id);
  }

  // Merged server side, and the whole user comes back so the client never guesses what was stored.
  @Patch('me/preferences')
  updatePreferences(@CurrentUser() user: AuthUser, @Body() dto: UpdatePreferencesDto) {
    return this.auth.updatePreferences(user.id, dto);
  }

  // Asked before the confirmation opens, so a refusal is read before a password is typed.
  @Get('me/deletion')
  accountDeletion(@CurrentUser() user: AuthUser) {
    return this.auth.accountDeletion(user.id);
  }

  // This and the password change check a secret, reachable with only a stolen session cookie.
  @ThrottleCredentials()
  @Delete('me')
  async deleteAccount(
    @CurrentUser() user: AuthUser,
    @Body() dto: DeleteAccountDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.deleteAccount(user.id, dto.password, {
      code: dto.code,
      recoveryCode: dto.recoveryCode,
    });
    res.clearCookie(ACCESS_COOKIE, this.baseCookie());
    res.clearCookie(REFRESH_COOKIE, this.baseCookie());
    return { ok: true };
  }

  @ThrottleCredentials()
  @Post('password')
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const persistent = await this.auth.changePassword(
      user.id,
      dto.currentPassword,
      dto.newPassword,
      (req.cookies as Record<string, string>)?.[REFRESH_COOKIE],
      { code: dto.code, recoveryCode: dto.recoveryCode },
    );
    // Old sessions were revoked; refresh the current one so the user stays logged in.
    this.setCookies(
      res,
      await this.auth.issueTokens(
        user.id,
        req.headers['user-agent'],
        this.clientIp(req),
        persistent,
      ),
    );
    return { ok: true };
  }

  @Get('sessions')
  sessions(@CurrentUser() user: AuthUser, @Req() req: Request) {
    const token = (req.cookies as Record<string, string>)?.[REFRESH_COOKIE];
    return this.auth.listSessions(user.id, token);
  }

  @Post('sessions/revoke-others')
  async revokeOthers(@CurrentUser() user: AuthUser, @Req() req: Request) {
    const token = (req.cookies as Record<string, string>)?.[REFRESH_COOKIE];
    await this.auth.revokeOtherSessions(user.id, token);
    return { ok: true };
  }

  @Delete('sessions/:id')
  async revokeSession(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.auth.revokeSession(user.id, id);
    return { ok: true };
  }

  private setCookies(res: Response, tokens: TokenPair): void {
    res.cookie(ACCESS_COOKIE, tokens.accessToken, this.baseCookie());
    // Remember me: a dated cookie; otherwise one the browser drops on closing.
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
      ...this.baseCookie(),
      ...(tokens.persistent ? { expires: tokens.refreshExpiresAt } : {}),
    });
  }

  private baseCookie(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.get('COOKIE_SECURE', { infer: true }),
      path: '/',
    };
  }
}
