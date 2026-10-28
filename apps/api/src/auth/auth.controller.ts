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
  TotpCodeDto,
  DisableTotpDto,
  SecondFactorDto,
  DeleteAccountDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  ConfirmEmailDto,
} from './dto';
import { Public, CurrentUser, type AuthUser } from './decorators';
import type { AppConfig } from '../config/configuration';
import { SettingsService, REGISTRATION_KEY, DEMO_KEY } from '../settings/settings.service';
import { msg } from '../common/errors';
import {
  ThrottleAccountRequests,
  ThrottleCredentials,
  trustedRequestIp,
} from '../common/throttling';

const ACCESS_COOKIE = 'access_token';
const REFRESH_COOKIE = 'refresh_token';

/**
 * The address stored on a session, which the list under Settings then Security shows.
 *
 * That list exists so a reader can spot a sign-in that is not theirs, so the address on it
 * must be one the party signing in could not choose. That is the same question the rate
 * limiter answers, and it has to have the same answer: `trustedRequestIp` in
 * common/throttling.ts, asked rather than repeated here, since two readings of one trust
 * judgement drift and the gap between them is the hole.
 *
 * With nothing declared it answers nothing and the connection's own address is recorded,
 * the only address a client cannot claim. Reading the first hop of the forwarded chain
 * instead lets anyone signing in choose the address the screen shows, so an intrusion can
 * be made to read as the owner's own laptop on the one screen built to catch it.
 */
function clientIp(req: Request, hops: number, proxies?: BlockList): string | undefined {
  return (
    trustedRequestIp(req.headers, hops, proxies) || req.ip || req.socket?.remoteAddress || undefined
  );
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly settings: SettingsService,
  ) {}

  /**
   * The address to store on a session this request creates. A missing declaration reads
   * as zero proxies, the same stand-in the throttler's guard uses for a config it was
   * wired without: no proxy declared, record the connection.
   */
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

  private demoEnabled() {
    return this.settings.getBool(DEMO_KEY, this.config.get('DEMO_SEED_ENABLED', { infer: true }));
  }

  // Public config the login screen reads (e.g. whether sign-up is open).
  @Public()
  @Get('config')
  async authConfig() {
    return {
      registrationEnabled: await this.registrationEnabled(),
      // Only offered when demo mode is on AND the account is actually seeded:
      // turning the mode off leaves the user row behind on purpose.
      demoAvailable: (await this.demoEnabled()) && (await this.auth.findDemoUser()) !== null,
    };
  }

  // One-click login into the read-only demonstration account, when seeded.
  @Public()
  @Post('demo')
  async demoLogin(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!(await this.demoEnabled())) throw new ForbiddenException(msg('auth.demoDisabled'));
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
    const user = await this.auth.validateUser(dto);
    // The same refusal `demoLogin` gives, since the demonstration account is reachable
    // here too and its credentials are in the documentation: turning the mode off has to
    // close both doors, not just the one-click one.
    if (user.isDemo && !(await this.demoEnabled())) {
      throw new ForbiddenException(msg('auth.demoDisabled'));
    }
    const tokens = await this.auth.issueTokens(
      user.id,
      req.headers['user-agent'],
      this.clientIp(req),
      dto.rememberMe !== false,
    );
    this.setCookies(res, tokens);
    return user;
  }

  @Public()
  @Post('refresh')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = (req.cookies as Record<string, string>)?.[REFRESH_COOKIE];
    if (!token) throw new UnauthorizedException(msg('auth.missingRefreshToken'));
    const tokens = await this.auth.rotate(token, await this.demoEnabled());
    this.setCookies(res, tokens);
    return { ok: true };
  }

  // Request a password reset link. Always returns ok (no account enumeration).
  @Public()
  @ThrottleAccountRequests()
  @Post('forgot-password')
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.auth.requestPasswordReset(dto.identifier);
    return { ok: true };
  }

  // The link mailed to a new address. Public: it may be opened in another browser.
  @Public()
  @Post('confirm-email')
  async confirmEmail(@Body() dto: ConfirmEmailDto) {
    await this.auth.confirmEmail(dto.token);
    return { ok: true };
  }

  // Complete a password reset with a valid token.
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

  // --- TOTP two-factor auth (authenticated) ---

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
  async enableTotp(@CurrentUser() user: AuthUser, @Body() dto: TotpCodeDto) {
    // Returns the initial recovery codes in clear; they are shown to the user once.
    return this.auth.enableTotp(user.id, dto.code);
  }

  // A code in the ordinary case; a password for the account whose stored secret this
  // instance can no longer decrypt, and which no code could therefore ever satisfy.
  // Which one is required is decided in the service, from the row, never from here.
  @ThrottleCredentials()
  @Post('2fa/disable')
  async disableTotp(@CurrentUser() user: AuthUser, @Body() dto: DisableTotpDto) {
    await this.auth.disableTotp(user.id, { code: dto.code, password: dto.password });
    return { ok: true };
  }

  // A fresh set is itself a second-factor proof, so one has to be shown to get it:
  // same strict limit as the routes beside it, a code being checked here too.
  @ThrottleCredentials()
  @Post('2fa/recovery-codes')
  regenerateRecoveryCodes(@CurrentUser() user: AuthUser, @Body() dto: SecondFactorDto) {
    // Fresh set, shown once; the previous set is invalidated.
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

  // One key at a time, merged server side: the web app patches whatever the reader just
  // changed, and returns the whole user so the client never guesses what was stored.
  @Patch('me/preferences')
  updatePreferences(@CurrentUser() user: AuthUser, @Body() dto: UpdatePreferencesDto) {
    return this.auth.updatePreferences(user.id, dto);
  }

  // What the delete below would answer, asked before the confirmation dialog opens,
  // so a refusal is read instead of a password being typed for nothing.
  @Get('me/deletion')
  accountDeletion(@CurrentUser() user: AuthUser) {
    return this.auth.accountDeletion(user.id);
  }

  // Both of these verify the current password before acting, so they check a secret
  // too, and both are reachable with nothing but a stolen session cookie.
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
    // Persistent (remember me): a dated cookie that survives browser restarts.
    // Otherwise a session cookie cleared when the browser closes.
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
