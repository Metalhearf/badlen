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
import { AuthService, type TokenPair } from './auth.service';
import {
  RegisterDto,
  LoginDto,
  UpdateProfileDto,
  UpdatePreferencesDto,
  ChangePasswordDto,
  TotpCodeDto,
  DisableTotpDto,
  DeleteAccountDto,
  ForgotPasswordDto,
  ResetPasswordDto,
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
 * That list exists so a reader can spot a sign-in that is not theirs, so the address on
 * it must be one the party signing in could not choose. Which is the same question the
 * rate limiter answers about which address a budget is charged to, and it has to have
 * the same answer: the operator's `TRUSTED_PROXY_HOPS` declaration, and the entry of the
 * forwarded chain a proxy of theirs wrote. `trustedRequestIp` in common/throttling.ts is
 * that reading, and is asked rather than repeated here, since two readings of one trust
 * judgement drift and the gap between them is the hole. With nothing declared it answers
 * nothing, and the connection's own address is recorded, the only address a client cannot
 * claim.
 *
 * What this replaced, and why it mattered: the first hop of the forwarded chain, which is
 * whatever the client put there. Anyone signing in chose the address the screen showed,
 * the owner's included, so an intrusion could be made to read as the owner's own laptop
 * on the single screen built to catch it. The chain read from the right, by as many hops
 * as were declared, is not a client's to pick: a hop they prepend is further left than
 * anything the trusted proxy appended, and so is never the one read.
 */
function clientIp(req: Request, hops: number): string | undefined {
  return trustedRequestIp(req.headers, hops) || req.ip || req.socket?.remoteAddress || undefined;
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
    return clientIp(req, this.config.get('TRUSTED_PROXY_HOPS', { infer: true }) ?? 0);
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
    const tokens = await this.auth.issueTokens(
      user.id,
      req.headers['user-agent'],
      this.clientIp(req),
    );
    // Session cookie (not persistent): the demo should not linger across restarts.
    this.setCookies(res, tokens, false);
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
    const tokens = await this.auth.issueTokens(
      user.id,
      req.headers['user-agent'],
      this.clientIp(req),
    );
    this.setCookies(res, tokens, dto.rememberMe !== false);
    return user;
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

  // Request a password reset link. Always returns ok (no account enumeration).
  @Public()
  @ThrottleAccountRequests()
  @Post('forgot-password')
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.auth.requestPasswordReset(dto.identifier);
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

  @Post('2fa/recovery-codes')
  regenerateRecoveryCodes(@CurrentUser() user: AuthUser) {
    // Fresh set, shown once; the previous set is invalidated.
    return this.auth.regenerateRecoveryCodes(user.id);
  }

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
    await this.auth.changePassword(user.id, dto.currentPassword, dto.newPassword);
    // Old sessions were revoked; refresh the current one so the user stays logged in.
    this.setCookies(
      res,
      await this.auth.issueTokens(user.id, req.headers['user-agent'], this.clientIp(req)),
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

  private setCookies(res: Response, tokens: TokenPair, persistent = true): void {
    res.cookie(ACCESS_COOKIE, tokens.accessToken, this.baseCookie());
    // Persistent (remember me): a dated cookie that survives browser restarts.
    // Otherwise a session cookie cleared when the browser closes.
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
      ...this.baseCookie(),
      ...(persistent ? { expires: tokens.refreshExpiresAt } : {}),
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
