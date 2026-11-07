import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import * as argon2 from 'argon2';
import { assertPasswordStrength } from './password-strength';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService, type EncryptedSecret } from '../crypto/secret-crypto.service';
import type { AppConfig } from '../config/configuration';
import type { RegisterDto, LoginDto } from './dto';
import { buildOtpauthUrl, checkTotpCode, generateTotpSecret, otpauthQrDataUrl } from './totp';
import { recordLifeSign } from '../hand-over/life-sign';
import { msg, msgWith } from '../common/errors';
import { currentLocale, storedLocale } from '../common/request-locale';
import { MailService } from '../mail/mail.service';
import { SESSION_401 } from './jwt-auth.guard';
import { refuseLastAdmin } from '../admin/last-admin';
import { isDatabaseUnreachable } from '../prisma/unreachable';
import { bankSessionsOf, closeBankSessions } from '../bank-sync/close-sessions';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  /** Whether the refresh cookie is dated ("Remember me") or dies with the browser. */
  persistent: boolean;
}

/**
 * Display preferences that follow the account. Every key optional: an absent one means
 * the reader never chose, so whatever the browser has stands. They ride on PublicUser
 * rather than living behind their own fetch, because the palette has to be known on every
 * page and this is the one payload every page already has.
 */
export interface UserPreferences {
  skin?: string;
  themeMode?: string;
  // Which colour-vision deficiency the chart hues are drawn for; `theme` keeps the palette's own.
  colorVision?: string;
  lang?: string;
  window?: string;
  dateFormat?: string;
  hiddenTiles?: string[];
  // Derived timeline items the reader hid; TimelineService reads it.
  hiddenTimeline?: string[];
  // Transactions the reader said were not notable, so never offered on the timeline again.
  dismissedSuggestions?: string[];
  // Labels of detected recurring expenses the reader said are not recurring; BudgetService reads it.
  dismissedRecurring?: string[];
  sidebarCollapsed?: boolean;
  amountsHidden?: boolean;
  // A milestone of their own on /projections, as a decimal string; the empty string is a
  // reader taking it back. `AnalyticsService` is what reads it.
  customMilestone?: string;
  // Which reference index /performance compares them to, a key of `BENCHMARKS`.
  // `AnalyticsService` is what turns it into a price series.
  benchmark?: string;
  // What share of the overview's top row the wealth curve takes, in percent. Read by
  // nothing here: the browser is the only thing that lays that row out.
  overviewSplit?: number;
  // Where the two rules of the three-card row a wide window draws sit, in percent.
  overviewSplitWide?: number[];
}

export interface PublicUser {
  id: string;
  email: string;
  username: string;
  firstName: string | null;
  lastName: string | null;
  avatarIcon: string | null;
  avatarColor: string | null;
  role: string;
  isDemo: boolean;
  /** An address asked for and not yet confirmed from its own mailbox. */
  pendingEmail: string | null;
  preferences: UserPreferences;
}

/**
 * What may be put in front of an irreversible act, beside the password.
 *
 * Two fields and not one, the way the sign-in screen already asks: the authenticator
 * code, and the one-time recovery code that stands in for it when the phone is gone.
 * Both optional, because an account without 2FA is asked for neither.
 */
export interface SecondFactorProof {
  code?: string;
  recoveryCode?: string;
}

/**
 * The answer to "may I delete my own account?", asked before the confirmation
 * dialog rather than discovered after the password was typed.
 */
export interface AccountDeletion {
  allowed: boolean;
  /** Which rule refused, when one did. */
  blockedBy?: 'demo' | 'lastAdmin';
  /** Allowed, but this is the instance's only real account: it will be left empty. */
  lastRealUser: boolean;
}

export interface TotpSetup {
  otpauthUrl: string;
  secret: string;
  qrDataUrl: string;
}

/**
 * What may be put in front of turning the second factor off.
 *
 * A code in the ordinary case, a password in the one case where no code can exist
 * any more. Both optional here because which of the two is required is decided by
 * the server from the state of the stored secret, never by which field arrived.
 */
export interface TotpDisableProof {
  code?: string;
  password?: string;
}

/**
 * What the security card is allowed to say about the second factor.
 *
 * `secretReadable` is false only for an account whose stored TOTP secret no longer
 * decrypts, which happens when the instance runs on a `SECRET_ENCRYPTION_KEY` other
 * than the one that wrote it. It is computed here, from the row, for the same reason
 * `CredentialsService.list` opens each key before calling it configured: a screen that
 * offers a code field no code can ever satisfy is a screen telling a lie.
 */
export interface TotpStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
  secretReadable: boolean;
}

@Injectable()
export class AuthService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly secrets: SecretCryptoService,
    private readonly mail: MailService,
  ) {}

  /**
   * Wraps the recovery codes still stored as a bare SHA-256 in argon2id, where they lie:
   * no cleartext is needed, so nobody's codes stop working, and a database copy taken
   * from now on no longer gives them back in one unsalted sweep. Idempotent.
   */
  async onApplicationBootstrap(): Promise<void> {
    try {
      const users = await this.prisma.user.findMany({
        where: { recoveryCodes: { isEmpty: false } },
        select: { id: true, recoveryCodes: true },
      });
      let wrapped = 0;
      for (const user of users) {
        if (!user.recoveryCodes.some(isBareDigest)) continue;
        const recoveryCodes = await Promise.all(
          user.recoveryCodes.map(async (stored) =>
            isBareDigest(stored)
              ? LEGACY_PREFIX + (await argon2.hash(stored, { type: argon2.argon2id }))
              : stored,
          ),
        );
        await this.prisma.user.update({ where: { id: user.id }, data: { recoveryCodes } });
        wrapped += 1;
      }
      if (wrapped) this.logger.log(`Recovery codes of ${wrapped} account(s) wrapped in argon2id`);
    } catch (err) {
      if (!isDatabaseUnreachable(err)) throw err;
      this.logger.warn('Database unreachable at boot: legacy recovery codes wrapped next start');
    }
  }

  async register(dto: RegisterDto): Promise<PublicUser> {
    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ email: dto.email }, { username: dto.username }] },
    });
    if (existing) throw new ConflictException(msg('auth.identityTaken'));

    // The very first real (non-demo) account owns the instance: it becomes admin.
    // Refused before the row exists: the length rules the DTO applied cannot see that
    // "motdepasse1234!" is worthless. See auth/password-strength.ts.
    assertPasswordStrength(dto.password);

    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const user = await this.prisma.$transaction(async (tx) => {
      // Serialises sign-ups, or two at once on a fresh instance would both count none.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('badlen:register'))`;
      const realUsers = await tx.user.count({ where: { isDemo: false } });
      return tx.user.create({
        data: {
          email: dto.email,
          username: dto.username,
          passwordHash,
          role: realUsers === 0 ? 'admin' : 'user',
        },
      });
    });
    return this.toPublic(user);
  }

  async validateUser(dto: LoginDto): Promise<PublicUser> {
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ email: dto.identifier }, { username: dto.identifier }] },
    });
    // Verify against a dummy hash when the user is missing to reduce timing leaks.
    const hash = user?.passwordHash ?? DUMMY_HASH;
    const ok = await argon2.verify(hash, dto.password).catch(() => false);
    if (!user || !ok || this.demoClosed(user)) {
      throw new UnauthorizedException(msg('auth.invalidCredentials'));
    }

    // Second factor. When 2FA is on we never issue tokens on the password alone.
    // A missing and an invalid code return the same body so neither is distinguishable.
    if (user.totpEnabled) {
      const verdict = dto.code ? await this.checkUserTotp(user, dto.code) : 'wrong';
      const totpOk = verdict === 'ok';
      // A recovery code is a one-time fallback when the authenticator is unavailable.
      const recoveryOk =
        !totpOk && dto.recoveryCode
          ? await this.consumeRecoveryCode(user.id, dto.recoveryCode)
          : false;
      if (!totpOk && !recoveryOk) {
        // A spent code is told apart: the password is already proven, and a reader who
        // signs in again within the step of the code that enabled 2FA would otherwise
        // believe their authenticator is set wrong.
        throw new UnauthorizedException(
          verdict === 'spent'
            ? { totpRequired: true, codeSpent: true, message: msg('auth.codeSpent') }
            : { totpRequired: true, message: msg('auth.codeRequired') },
        );
      }
    }
    // A person typed the password, and the code when there is one: the relay's sign of life.
    await recordLifeSign(this.prisma, user.id, 'login');
    return this.toPublic(user);
  }

  /**
   * `openedAt` is for a renewal, which continues the session it replaces rather than
   * starting one: the row it writes keeps the day that session was opened, and this
   * instant becomes the last time it was used. `persistent` travels the same way.
   */
  async issueTokens(
    userId: string,
    userAgent?: string,
    ip?: string,
    persistent = true,
    openedAt?: Date,
  ): Promise<TokenPair> {
    const now = new Date();
    const refreshToken = randomBytes(48).toString('hex');
    const refreshExpiresAt = this.refreshExpiry(now);
    const session = await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: hashToken(refreshToken),
        expiresAt: refreshExpiresAt,
        userAgent: userAgent?.slice(0, 300) ?? null,
        ip: ip?.slice(0, 60) ?? null,
        createdAt: openedAt ?? now,
        lastUsedAt: openedAt ? now : null,
        persistent,
      },
      select: { id: true },
    });
    // `sid` names the session row this token was minted beside, which is what every
    // revocation below writes on: without it the access token outlived the act that
    // ended its session. `JwtAuthGuard` is what reads it back.
    const accessToken = await this.jwt.signAsync({ sub: userId, sid: session.id });
    return { accessToken, refreshToken, refreshExpiresAt, persistent };
  }

  async listSessions(userId: string, currentToken?: string) {
    const currentHash = currentToken ? hashToken(currentToken) : null;
    const rows = await this.prisma.refreshToken.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        userAgent: true,
        ip: true,
        createdAt: true,
        lastUsedAt: true,
        expiresAt: true,
        tokenHash: true,
      },
    });
    return rows.map((r) => ({
      id: r.id,
      userAgent: r.userAgent,
      ip: r.ip,
      createdAt: r.createdAt,
      // Never renewed yet, so the session was last seen when it was opened.
      lastUsedAt: r.lastUsedAt ?? r.createdAt,
      expiresAt: r.expiresAt,
      current: currentHash !== null && r.tokenHash === currentHash,
    }));
  }

  async revokeSession(userId: string, id: string): Promise<void> {
    const res = await this.prisma.refreshToken.updateMany({
      where: { id, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    // Somebody else's session, an already-revoked one and one that never existed all
    // answer the same 404, so the security page cannot show a device as signed out
    // that is not.
    if (res.count === 0) throw new NotFoundException(msg('auth.sessionNotFound'));
  }

  async revokeOtherSessions(userId: string, currentToken?: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(currentToken ? { tokenHash: { not: hashToken(currentToken) } } : {}),
      },
      data: { revokedAt: new Date() },
    });
    await this.prisma.user.update({ where: { id: userId }, data: NO_PENDING_EMAIL });
  }

  // The demonstration's password is published, so its account opens only while the switch is on.
  private demoClosed(user: { isDemo: boolean }): boolean {
    return user.isDemo && !this.config.get('DEMO_SEED_ENABLED', { infer: true });
  }

  /** When a refresh token issued now stops working. */
  private refreshExpiry(from: Date = new Date()): Date {
    const days = this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });
    return new Date(from.getTime() + days * 86_400_000);
  }

  /**
   * Spend a refresh token and hand back a rotated pair.
   *
   * The spending is one conditional write, so of several requests carrying the same
   * token exactly one finds it unspent and the rest are refused rather than each opening
   * a session of its own. The pair that comes back continues the session rather than
   * starting one, which is why the day it was opened travels with it.
   */
  async rotate(refreshToken: string): Promise<TokenPair> {
    const now = new Date();
    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
      include: { user: { select: { isDemo: true } } },
    });
    if (record?.user && this.demoClosed(record.user)) {
      throw new UnauthorizedException(msg('auth.invalidRefreshToken'));
    }
    const spent = record
      ? await this.prisma.refreshToken.updateMany({
          where: { id: record.id, revokedAt: null, expiresAt: { gt: now } },
          data: { revokedAt: now },
        })
      : { count: 0 };
    if (!record || spent.count === 0) {
      throw new UnauthorizedException(msg('auth.invalidRefreshToken'));
    }
    return this.issueTokens(
      record.userId,
      record.userAgent ?? undefined,
      record.ip ?? undefined,
      record.persistent,
      record.createdAt,
    );
  }

  async revoke(refreshToken: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  // --- TOTP two-factor auth ---

  /** Generate a fresh secret, store it encrypted as PENDING (not yet enabled), return the setup. */
  async setupTotp(userId: string): Promise<TotpSetup> {
    const user = await this.requireUser(userId);
    // Same refusal as `enableTotp`, for the same reason: turning a live second factor
    // off goes through `disableTotp`, which asks for a code. Without it a session alone
    // overwrites the secret, clears the flag and re-points the factor.
    if (user.totpEnabled) throw new BadRequestException(msg('auth.totpAlreadyEnabled'));
    const secret = generateTotpSecret();
    const enc = this.secrets.encrypt(secret);
    await this.prisma.user.update({
      where: { id: userId },
      // Store the pending secret but keep 2FA disabled until a code is confirmed.
      data: { totpSecret: JSON.stringify(enc), totpEnabled: false },
    });
    const otpauthUrl = buildOtpauthUrl(user.username, secret);
    return { otpauthUrl, secret, qrDataUrl: await otpauthQrDataUrl(otpauthUrl) };
  }

  /**
   * Verify the code against the pending secret and, on success, turn 2FA on.
   * Also mints the initial set of recovery codes, returned once in clear.
   */
  async enableTotp(
    userId: string,
    code: string,
    password: string,
  ): Promise<{ recoveryCodes: string[] }> {
    const user = await this.requireUser(userId);
    if (user.totpEnabled) throw new BadRequestException(msg('auth.totpAlreadyEnabled'));
    const ok = await argon2.verify(user.passwordHash, password).catch(() => false);
    if (!ok) throw new UnauthorizedException(msg('auth.wrongPassword'));
    if (!user.totpSecret) throw new BadRequestException(msg('auth.totpNoPendingSetup'));
    const verdict = await this.checkUserTotp(user, code);
    if (verdict !== 'ok') throw new BadRequestException(codeRefusal(verdict));
    const recoveryCodes = generateRecoveryCodes();
    await this.prisma.user.update({
      where: { id: userId },
      data: { totpEnabled: true, recoveryCodes: await hashRecoveryCodes(recoveryCodes) },
    });
    return { recoveryCodes };
  }

  /**
   * Verify the code, then clear the secret and turn 2FA off.
   *
   * One exception, because of a door that could otherwise never be opened again: an
   * instance restored under another `SECRET_ENCRYPTION_KEY` holds a secret it cannot
   * read, so the paired authenticator produces codes nothing here can check and the
   * account is stuck on a second factor with nothing but recovery codes.
   *
   * So when, and only when, the stored secret does not decrypt, the password takes the
   * code's place. Three things keep that narrow: the server decides, through
   * `totpSecretIsLost` on the row, and nothing a request carries reaches that decision;
   * the password is still verified, in the holder's own session behind the JWT guard,
   * which is strictly more than the recovery code that already gets such an account in;
   * and the unreadable secret and the recovery codes are erased with the flag, so nothing
   * is left half-standing.
   *
   * A `totpEnabled` account whose secret is null keeps the refusal: nothing in this build
   * writes that state, and a broken invariant is not a reason to hand out a way around
   * 2FA.
   */
  async disableTotp(userId: string, proof: TotpDisableProof): Promise<void> {
    const user = await this.requireUser(userId);
    if (!user.totpEnabled) throw new BadRequestException(msg('auth.totpNotEnabled'));

    if (this.totpSecretIsLost(user)) {
      // Says which of the two is missing rather than judging a code it cannot check.
      if (!proof.password) {
        throw new BadRequestException(msg('auth.totpSecretUnreadable'));
      }
      const ok = await argon2.verify(user.passwordHash, proof.password).catch(() => false);
      if (!ok) throw new UnauthorizedException(msg('auth.wrongPassword'));
    } else {
      const verdict = proof.code ? await this.checkUserTotp(user, proof.code) : 'wrong';
      if (verdict !== 'ok') throw new BadRequestException(codeRefusal(verdict));
    }

    await this.prisma.user.update({
      where: { id: userId },
      // Clearing 2FA also voids any leftover recovery codes, and the secret that could
      // not be opened leaves with them.
      data: { totpSecret: null, totpEnabled: false, recoveryCodes: [] },
    });
  }

  async totpStatus(userId: string): Promise<TotpStatus> {
    const user = await this.requireUser(userId);
    return {
      enabled: user.totpEnabled,
      recoveryCodesLeft: user.recoveryCodes.length,
      // The same predicate `disableTotp` branches on, so the card cannot offer a field
      // the route would then refuse. An account without a second factor has no secret
      // to fail to read, and answers true.
      secretReadable: !this.totpSecretIsLost(user),
    };
  }

  /**
   * Mint a fresh set of recovery codes for an enabled account, invalidating the old set.
   *
   * Proved by the current second factor, like `disableTotp` next door and for the same
   * reason: a recovery code is a complete second-factor proof, accepted at sign-in and
   * in front of the account deletion and the erasure, so a session alone minting one
   * produces the very proof the session is held to, and voids the holder's standing set
   * on the way.
   */
  async regenerateRecoveryCodes(
    userId: string,
    proof: SecondFactorProof,
  ): Promise<{ recoveryCodes: string[] }> {
    const user = await this.requireUser(userId);
    if (!user.totpEnabled) throw new BadRequestException(msg('auth.totpNotEnabled'));
    await this.requireSecondFactor(user, proof);
    const recoveryCodes = generateRecoveryCodes();
    await this.prisma.user.update({
      where: { id: userId },
      data: { recoveryCodes: await hashRecoveryCodes(recoveryCodes) },
    });
    return { recoveryCodes };
  }

  /**
   * If the supplied code matches a stored recovery code, remove it (one-time use) and
   * return true. Returns false when no code matches, or when another request spent it first.
   */
  async consumeRecoveryCode(userId: string, code: string): Promise<boolean> {
    const user = await this.requireUser(userId);
    // Each stored form carries its own salt, so the supplied code is checked against
    // every entry rather than hashed once and looked up.
    let spent: string | undefined;
    for (const stored of user.recoveryCodes) {
      if (await recoveryCodeMatches(stored, code)) {
        spent = stored;
        break;
      }
    }
    if (spent === undefined) return false;
    // One statement that checks and removes, so two requests cannot both spend the code,
    // and two codes spent together cannot write back each other's.
    const removed = await this.prisma.$executeRaw`
      UPDATE "User" SET "recoveryCodes" = array_remove("recoveryCodes", ${spent})
      WHERE id = ${userId} AND ${spent} = ANY("recoveryCodes")`;
    return removed === 1;
  }

  /**
   * Refuse unless the account's second factor is satisfied, and ask nothing of an account
   * that has none. Consumes the recovery code when one is what proved it.
   *
   * A password proves somebody knew a secret once; a second factor proves somebody is
   * here now, which is what matters in front of an act that cannot be undone. That is why
   * it guards the erasure and the account deletion and not a rename.
   *
   * Nothing is asked of an account without 2FA: a self-hosted instance often holds one
   * person who never turned it on, and refusing them the erasure of their own data would
   * be a defect wearing the costume of a precaution.
   *
   * Recovery codes count, through `consumeRecoveryCode`, so there is one story about what
   * a recovery code is. A lost phone must not lock somebody out of their own data.
   *
   * The refusals are told apart, unlike `validateUser`'s: whoever reaches here already
   * holds a valid session and has been told the password was right, so a single "failed"
   * buys no secrecy and costs the honest reader the ability to know what to retype.
   */
  /** The password, then the second factor: a wrong password never spends a recovery code. */
  async requireOwner(userId: string, password: string, proof: SecondFactorProof): Promise<void> {
    const user = await this.requireUser(userId);
    const ok = await argon2.verify(user.passwordHash, password).catch(() => false);
    if (!ok) throw new UnauthorizedException(msg('auth.wrongPassword'));
    await this.requireSecondFactor(user, proof);
  }

  async requireSecondFactor(
    user: {
      id: string;
      totpEnabled: boolean;
      totpSecret: string | null;
      totpLastStep: number | null;
    },
    proof: SecondFactorProof,
  ): Promise<void> {
    if (!user.totpEnabled) return;

    if (proof.code) {
      const verdict = await this.checkUserTotp(user, proof.code);
      if (verdict === 'ok') return;
      throw new UnauthorizedException(codeRefusal(verdict));
    }

    if (proof.recoveryCode) {
      if (await this.consumeRecoveryCode(user.id, proof.recoveryCode)) return;
      // Spent and never-issued get the same sentence, honestly: only the hashes of the
      // codes still standing are kept, so a used one leaves nothing to recognise.
      throw new UnauthorizedException(msg('auth.recoveryCodeSpent'));
    }

    throw new UnauthorizedException(msg('auth.codeRequired'));
  }

  /**
   * Decrypt the stored secret, verify a code against it, and refuse a code already spent.
   *
   * A bare verification accepts a TOTP code for as long as it is on screen, so a code read
   * over a shoulder or captured by a proxy can be replayed within its window. `totpLastStep`
   * is the watermark that closes that: a code whose step is at or below it is refused, and
   * every accepted code advances it. Says `spent` for a right code already used, and
   * persists the new watermark on success.
   */
  private async checkUserTotp(
    user: { id: string; totpSecret: string | null; totpLastStep: number | null },
    code: string,
  ): Promise<'ok' | 'spent' | 'wrong'> {
    const secret = this.readTotpSecret(user.totpSecret);
    if (secret === null) return 'wrong';
    const { valid, timeStep } = checkTotpCode(secret, code, user.totpLastStep);
    if (!valid) return checkTotpCode(secret, code).valid ? 'spent' : 'wrong';
    // Raised only from below, so of two requests carrying one code the second is a replay.
    const { count } = await this.prisma.user.updateMany({
      where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: timeStep } }] },
      data: { totpLastStep: timeStep },
    });
    return count === 1 ? 'ok' : 'spent';
  }

  /**
   * The stored secret in clear, or null when this instance cannot open it.
   *
   * Null covers both nothing stored and stored under another `SECRET_ENCRYPTION_KEY`;
   * `totpSecretIsLost` is what tells those two apart, in the one place the difference
   * matters.
   */
  private readTotpSecret(storedSecret: string | null): string | null {
    if (!storedSecret) return null;
    try {
      return this.secrets.decrypt(JSON.parse(storedSecret) as EncryptedSecret);
    } catch {
      return null;
    }
  }

  /**
   * The one server-side fact that lets a password stand in for a code.
   *
   * True for an account whose second factor is on, whose secret is there, and whose
   * secret does not decrypt: the shape a restore under another `SECRET_ENCRYPTION_KEY`
   * leaves behind. Nothing a request carries takes part in this, which is what keeps
   * the degraded path from being something an attacker can ask for.
   *
   * A missing secret is deliberately not this state. Nothing in this build writes a
   * `totpEnabled` row without a secret, so meeting one means an invariant broke, and a
   * broken invariant is not a reason to hand out a way around 2FA.
   */
  private totpSecretIsLost(user: { totpEnabled: boolean; totpSecret: string | null }): boolean {
    if (!user.totpEnabled || user.totpSecret === null) return false;
    return this.readTotpSecret(user.totpSecret) === null;
  }

  /**
   * The row the access token names, or a refused session.
   *
   * A token this instance signed itself can outlive the account it names: a restored
   * backup, a database rebuilt under a running browser. `findUniqueOrThrow` made that a
   * raw Prisma failure, so the API answered 500, and the web client, which knows a single
   * cause for a failing `/auth/me`, told the reader the server was unreachable and kept
   * retrying against a server that was perfectly well. It is a session matching nothing,
   * which is a 401, and it carries the guard's own marker so the client reads it exactly
   * as it reads an expired token.
   *
   * Every method here takes its `userId` from the token, so they all share this default.
   */
  async requireUser(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw sessionUserGone();
    return user;
  }

  async me(userId: string): Promise<PublicUser> {
    const user = await this.requireUser(userId);
    return this.toPublic(user);
  }

  /**
   * A new email address is where the next reset link goes, so asking for one is guarded
   * like the password: the current password, the second factor when there is one. It
   * then waits for a link mailed to it, and replaces the old address only once that link
   * is opened (`confirmEmail`), so the address has proved it reaches its owner.
   */
  async updateProfile(
    userId: string,
    dto: {
      email?: string;
      username?: string;
      firstName?: string;
      lastName?: string;
      avatarIcon?: string | null;
      avatarColor?: string | null;
      currentPassword?: string;
    } & SecondFactorProof,
  ): Promise<PublicUser> {
    const current = await this.requireUser(userId);
    const email = dto.email !== undefined && dto.email !== current.email ? dto.email : undefined;
    if (email || dto.username) {
      await this.refuseTakenIdentity(userId, email, dto.username);
    }
    let token: string | undefined;
    if (email) {
      const ok = await argon2
        .verify(current.passwordHash, dto.currentPassword ?? '')
        .catch(() => false);
      if (!ok) throw new UnauthorizedException(msg('auth.wrongPassword'));
      await this.requireSecondFactor(current, { code: dto.code, recoveryCode: dto.recoveryCode });
      token = randomBytes(32).toString('hex');
    }
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        username: dto.username,
        // Empty string clears the name.
        ...(dto.firstName !== undefined ? { firstName: dto.firstName || null } : {}),
        ...(dto.lastName !== undefined ? { lastName: dto.lastName || null } : {}),
        avatarIcon: dto.avatarIcon,
        avatarColor: dto.avatarColor,
        ...(token
          ? {
              pendingEmail: email,
              emailTokenHash: hashToken(token),
              emailTokenExpiresAt: new Date(Date.now() + LINK_TTL_MS),
            }
          : {}),
      },
    });
    if (token && email) {
      const url = `${this.config.get('WEB_ORIGIN', { infer: true })}/confirmer-adresse?token=${token}`;
      this.sendLink('email', user.username, email, url);
    }
    return this.toPublic(user);
  }

  /** Make the pending address the account's own, from the link that was mailed to it. */
  async confirmEmail(token: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { emailTokenHash: hashToken(token), emailTokenExpiresAt: { gt: new Date() } },
    });
    if (!user?.pendingEmail) throw new GoneException(msg('auth.emailLinkInvalid'));
    await this.refuseTakenIdentity(user.id, user.pendingEmail);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        email: user.pendingEmail,
        pendingEmail: null,
        emailTokenHash: null,
        emailTokenExpiresAt: null,
        // A reset link already sent went to the address being left.
        resetTokenHash: null,
        resetTokenExpiresAt: null,
      },
    });
    // The address being left is told, so a change its owner did not make does not go unseen.
    const locale = storedLocale(user);
    void this.mail
      .send(
        this.mail.compose(user.email, locale, msg('mail.emailChangedSubject', locale), [
          msgWith('mail.emailChangedBody', user.pendingEmail, locale),
        ]),
      )
      .catch((err: unknown) => {
        this.logger.error(
          `Address change notice for "${user.username}" failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }

  /** Drops an address change still waiting for its link. */
  async cancelPendingEmail(userId: string): Promise<PublicUser> {
    await this.requireUser(userId);
    return this.toPublic(
      await this.prisma.user.update({ where: { id: userId }, data: NO_PENDING_EMAIL }),
    );
  }

  private async refuseTakenIdentity(userId: string, email?: string, username?: string) {
    const clash = await this.prisma.user.findFirst({
      where: {
        id: { not: userId },
        OR: [...(email ? [{ email }] : []), ...(username ? [{ username }] : [])],
      },
    });
    if (clash) throw new ConflictException(msg('auth.identityTaken'));
  }

  /**
   * Whether this account may delete itself, and what the reader should be told.
   *
   * The last administrator is refused while other real people still use the instance,
   * because the loss falls on their access: they would be left with no administration
   * until somebody restarted the API, and then with an administrator promoted behind
   * their back. A warning is honest only when the person deciding is the only one harmed,
   * which is the case of the sole real account.
   *
   * The demonstration account is not a real user in this count, the same convention the
   * promotion at boot follows.
   */
  async accountDeletion(userId: string): Promise<AccountDeletion> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, isDemo: true },
    });
    if (!user) throw sessionUserGone();
    if (user.isDemo) return { allowed: false, blockedBy: 'demo', lastRealUser: false };
    const others = await this.prisma.user.count({ where: { isDemo: false, id: { not: userId } } });
    if (others === 0) return { allowed: true, lastRealUser: true };
    if (user.role === 'admin') {
      const admins = await this.prisma.user.count({ where: { role: 'admin', isDemo: false } });
      if (admins <= 1) return { allowed: false, blockedBy: 'lastAdmin', lastRealUser: false };
    }
    return { allowed: true, lastRealUser: false };
  }

  /**
   * Permanently delete the account and all its data after verifying the password and,
   * when the account carries one, the second factor.
   *
   * The password is checked before the code and that order is not stylistic: a recovery
   * code is spent by being checked, so checking it under a wrong password would burn one
   * of the reader's ten codes on somebody else's failed attempt.
   */
  async deleteAccount(
    userId: string,
    password: string,
    proof: SecondFactorProof = {},
  ): Promise<void> {
    const user = await this.requireUser(userId);
    // Refused before the password is even looked at: asking someone to type their
    // password and only then telling them no is an insult to the decision.
    const deletion = await this.accountDeletion(userId);
    if (!deletion.allowed) {
      throw new ForbiddenException(
        msg(
          deletion.blockedBy === 'demo' ? 'auth.demoCannotBeDeleted' : 'auth.lastAdminSelfDelete',
        ),
      );
    }
    const ok = await argon2.verify(user.passwordHash, password).catch(() => false);
    if (!ok) throw new UnauthorizedException(msg('auth.wrongPassword'));
    await this.requireSecondFactor(user, proof);
    // Before the key goes with the rest: the bank keeps a consent until told otherwise.
    await closeBankSessions(
      this.prisma,
      this.secrets,
      userId,
      bankSessionsOf(await this.prisma.account.findMany({ where: { userId } })),
    );
    await this.prisma.$transaction(async (tx) => {
      // The count above is advisory; this locked one is what two administrators leaving
      // at the same moment cannot both pass.
      if (user.role === 'admin' && !deletion.lastRealUser) {
        await refuseLastAdmin(tx, userId, 'auth.lastAdminSelfDelete');
      }
      // Every user-scoped relation cascades on delete.
      await tx.user.delete({ where: { id: userId } });
    });
  }

  /** Answers whether the session it was asked from wanted to be remembered. */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    currentToken?: string,
  ): Promise<boolean> {
    const user = await this.requireUser(userId);
    const ok = await argon2.verify(user.passwordHash, currentPassword).catch(() => false);
    if (!ok) throw new UnauthorizedException(msg('auth.wrongCurrentPassword'));
    // After the current password is proved, never before: this is the expensive check,
    // and whoever has not proved they are the account cannot be allowed to spend it.
    assertPasswordStrength(newPassword);
    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    await this.prisma.user.update({
      where: { id: userId },
      // A reset link is the other way into this account, so the change that ends the
      // old password ends it too: a link minted an hour ago would otherwise outlive the
      // very act taken to shut that access down. `resetPassword` already clears both
      // columns in the other direction.
      data: { passwordHash, resetTokenHash: null, resetTokenExpiresAt: null, ...NO_PENDING_EMAIL },
    });
    const session = currentToken
      ? await this.prisma.refreshToken.findFirst({
          where: { userId, tokenHash: hashToken(currentToken) },
          select: { persistent: true },
        })
      : null;
    // Revoke every other session so a compromised password can't linger.
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return session?.persistent ?? false;
  }

  /**
   * Start a password reset: mint a single-use token for the matching account and
   * surface it as a link. Never reveals whether the identifier exists (no
   * enumeration) and never resets the demo account. With a mail server configured, and
   * an address the reader can reach, the link is emailed; otherwise it is written to the
   * server logs so the admin, who has server access, can retrieve it.
   */
  async requestPasswordReset(identifier: string): Promise<void> {
    const id = identifier.trim();
    if (!id) return;
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ email: id }, { username: id }], isDemo: false },
    });
    if (!user) return;
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + LINK_TTL_MS);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { resetTokenHash: hashToken(token), resetTokenExpiresAt: expiresAt },
    });
    const url = `${this.config.get('WEB_ORIGIN', { infer: true })}/reinitialiser?token=${token}`;
    this.sendLink('reset', user.username, user.email, url);
  }

  /**
   * Not awaited, and that is the point: a known address would otherwise answer as slowly
   * as the mail server takes while an unknown one answers at once, and that gap tells an
   * enumerator which addresses exist. It also means no mail failure can take the reset
   * request down with it, which is the second half of the same decision.
   *
   * Whatever the server does, the link survives: with no mail configured, with an origin
   * only this machine can open, and whenever a send is refused, it goes to the log.
   */
  private sendLink(kind: 'reset' | 'email', username: string, to: string, url: string): void {
    const what = kind === 'reset' ? 'Password reset' : 'Email confirmation';
    const log = () => this.logger.warn(`${what} link for "${username}" (valid 1h): ${url}`);
    const origin = this.config.get('WEB_ORIGIN', { infer: true });
    if (!readerCanOpen(origin)) {
      this.logger.warn(
        `PUBLIC_URL is "${origin}", which only this machine can open, so the ${kind === 'reset' ? 'reset' : 'confirmation'} link is not being emailed`,
      );
      log();
      return;
    }
    const locale = currentLocale();
    const message =
      kind === 'reset'
        ? this.mail.resetMessage(to, url, locale)
        : this.mail.emailChangeMessage(to, url, locale);
    void this.mail
      .send(message)
      .then((sent) => {
        if (!sent) log();
      })
      .catch((err: unknown) => {
        this.logger.error(
          `${what} mail for "${username}" failed: ${err instanceof Error ? err.message : String(err)}`,
        );
        log();
      });
  }

  /** Complete a password reset with a valid, unexpired token. */
  async resetPassword(token: string, newPassword: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { resetTokenHash: hashToken(token), resetTokenExpiresAt: { gt: new Date() } },
    });
    // 410 and not 400, so the screen can tell the two refusals apart: at 400 a password
    // refused for its weakness reads as an expired link, and the status is the only
    // signal that survives translation.
    if (!user) throw new GoneException(msg('auth.resetLinkInvalid'));
    // Same order as above, and for the same reason: the token is what proves the asker is
    // the account, so it is checked before the expensive estimate runs.
    assertPasswordStrength(newPassword);
    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, resetTokenHash: null, resetTokenExpiresAt: null, ...NO_PENDING_EMAIL },
    });
    // Revoke every session so old credentials can't linger after a reset.
    await this.prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** The demonstration user, if one has been seeded. */
  async findDemoUser(): Promise<PublicUser | null> {
    const user = await this.prisma.user.findFirst({ where: { isDemo: true } });
    return user ? this.toPublic(user) : null;
  }

  private toPublic(user: {
    id: string;
    email: string;
    username: string;
    firstName: string | null;
    lastName: string | null;
    avatarIcon: string | null;
    avatarColor: string | null;
    role: string;
    isDemo: boolean;
    pendingEmail?: string | null;
    preferences?: unknown;
  }): PublicUser {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      avatarIcon: user.avatarIcon,
      avatarColor: user.avatarColor,
      role: user.role,
      isDemo: user.isDemo,
      pendingEmail: user.pendingEmail ?? null,
      // The column is JSON, so anything could be in it; an object or nothing.
      preferences: (user.preferences as UserPreferences | null) ?? {},
    };
  }

  /**
   * Merge preferences into whatever is stored rather than replacing: the client sends the
   * one key that changed, and a second tab that changed another must not lose it.
   *
   * The keys the caller did not send are dropped before merging, because the global pipe
   * runs with `transform: true` and `plainToInstance` materialises every optional field
   * as a property holding `undefined`. A plain spread would overwrite the stored value
   * with nothing, and `JSON.stringify` then drops the key altogether. Filtering here keeps
   * the guarantee with the method that promises it.
   */
  async updatePreferences(userId: string, patch: UserPreferences): Promise<PublicUser> {
    const user = await this.requireUser(userId);
    const current = (user.preferences as UserPreferences | null) ?? {};
    const sent = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const merged = { ...current, ...sent };
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { preferences: merged as object },
    });
    return this.toPublic(updated);
  }
}

/** See `AuthService.requireUser`: a session whose account is gone is over, not broken. */
function sessionUserGone(): UnauthorizedException {
  return new UnauthorizedException({ message: msg('auth.sessionUserGone'), code: SESSION_401 });
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// Reset and email confirmation links are short-lived: one hour from request.
const LINK_TTL_MS = 60 * 60 * 1000;

// An address change was asked for under the password and the sessions of its day: what ends those ends it.
const NO_PENDING_EMAIL = { pendingEmail: null, emailTokenHash: null, emailTokenExpiresAt: null };

// --- Recovery (backup) codes ---

// Unambiguous lowercase alphabet: no 0/o, 1/l/i to avoid transcription errors.
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const RECOVERY_CODE_COUNT = 10;
const RECOVERY_GROUP_LEN = 4;
const RECOVERY_GROUPS = 2;

/** The stored forms of a whole set, hashed together rather than one after the other. */
function hashRecoveryCodes(codes: string[]): Promise<string[]> {
  return Promise.all(codes.map((c) => hashRecoveryCode(c)));
}

/** Generate a set of readable one-time recovery codes like "abcd-2345". */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes = new Set<string>();
  while (codes.size < count) {
    const groups: string[] = [];
    for (let g = 0; g < RECOVERY_GROUPS; g++) {
      let chunk = '';
      for (let i = 0; i < RECOVERY_GROUP_LEN; i++) {
        chunk += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
      }
      groups.push(chunk);
    }
    codes.add(groups.join('-'));
  }
  return [...codes];
}

function normalizeRecoveryCode(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * The stored form of a recovery code: the same argon2id the password gets.
 *
 * A code is eight characters over a 31-letter alphabet, which is 2^39.6 and about a
 * minute of one ordinary GPU. Under the bare SHA-256 this used to be, that single
 * sweep inverted every stored code of every account of every instance at once, since
 * nothing bound the digest to the row or to the deployment; argon2id carries its own
 * salt and its own cost, so the work has to be paid again for each code and is out of
 * reach even then. Deliberately not keyed by `SECRET_ENCRYPTION_KEY`, which would also
 * resist a database copy: a recovery code is the one way into an account whose stored
 * TOTP secret no longer opens, the state `disableTotp` above is written for, and a
 * stored form needing the lost key would close that door too.
 */
export async function hashRecoveryCode(code: string): Promise<string> {
  return argon2.hash(normalizeRecoveryCode(code), { type: argon2.argon2id });
}

/** Sets written before the change above: the bare SHA-256 of the code. */
const isBareDigest = (stored: string) => /^[0-9a-f]{64}$/.test(stored);

/** The form `onApplicationBootstrap` wraps a bare digest into: argon2id over that digest. */
const LEGACY_PREFIX = 'sha256+';

/**
 * Whether `stored` is the stored form of `code`.
 *
 * A bare digest is still honoured, so a database restored from before the wrap at boot
 * locks nobody out until the next start wraps it.
 */
export async function recoveryCodeMatches(stored: string, code: string): Promise<boolean> {
  const normalized = normalizeRecoveryCode(code);
  const digest = createHash('sha256').update(normalized).digest('hex');
  if (stored.startsWith(LEGACY_PREFIX)) {
    return argon2.verify(stored.slice(LEGACY_PREFIX.length), digest).catch(() => false);
  }
  if (isBareDigest(stored)) return stored === digest;
  return argon2.verify(stored, normalized).catch(() => false);
}

/**
 * Whether a reset link built on this origin is one the reader can follow.
 *
 * The address is `WEB_ORIGIN`, which the container fills from `PUBLIC_URL`, and both
 * carry a default: an operator who never set it boots with `localhost` and nothing says
 * so, so every link mailed out points at the reader's own machine. A wrong link is worse
 * than no link, because the reader spends the one hour it is valid on it, so a loopback
 * address refuses the send and the link goes to the log the way it does on an instance
 * with no mail server at all. Any other address is the operator's declaration and is
 * taken as written; nothing here can tell a LAN address that works from one that does not.
 */
export function readerCanOpen(origin: string): boolean {
  const host = URL.parse(origin)?.hostname;
  return host !== undefined && !/^(localhost|127(\.\d+){1,3}|0\.0\.0\.0|\[::1?\])$/i.test(host);
}

// Precomputed argon2id hash of a random string, used to equalize timing for unknown users.
const DUMMY_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHRzb21lc2FsdA$RdescudvJCsgt3ub+b+dWRWJTmaOWTMHu2AjbUesqFo';

/** What a refused code is told: a right code already used is not a wrong one. */
const codeRefusal = (verdict: 'spent' | 'wrong') =>
  msg(verdict === 'spent' ? 'auth.codeSpent' : 'auth.invalidCode');
