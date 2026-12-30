import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  HttpStatus,
  Inject,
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
import { or, type MutationUpdateInput } from '@prisma/orm-postgres/orm-client';
import { assertPasswordStrength } from './password-strength';
import { textList } from '../prisma/columns';
import type { Contract } from '../prisma/contract';
import { DB, type Db, type Queryable, type Tx } from '../prisma/db';
import { toJson } from '../common/json';
import {
  SecretCryptoService,
  secretContext,
  type EncryptedSecret,
} from '../crypto/secret-crypto.service';
import type { AppConfig } from '../config/configuration';
import type { RegisterDto, LoginDto } from './dto';
import { buildOtpauthUrl, checkTotpCode, generateTotpSecret, otpauthQrDataUrl } from './totp';
import { holdRelay, recordLifeSign } from '../hand-over/life-sign';
import { revokeEveryKey } from '../api-keys/api-keys.service';
import { passwordStillHeld, underCredentialLock } from './credential-lock';
import { formatRetryDelay, msg, msgWith } from '../common/errors';
import { currentLocale, storedLocale } from '../common/request-locale';
import { MailService } from '../mail/mail.service';
import { readAppVersion } from '../version/version';
import { SESSION_401 } from './jwt-auth.guard';
import { refuseLastAdmin } from '../admin/last-admin';
import { isDatabaseUnreachable } from '../prisma/unreachable';
import { bankSessionsCloser, bankSessionsOf } from '../bank-sync/close-sessions';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  /** Whether the refresh cookie is dated ("Remember me") or dies with the browser. */
  persistent: boolean;
}

/**
 * Display preferences that follow the account; an absent key means the browser's stands.
 * On PublicUser because every page needs the palette and already has that payload.
 */
export interface UserPreferences {
  skin?: string;
  themeMode?: string;
  // Which colour-vision deficiency the chart hues are drawn for; `theme` keeps the palette's own.
  colorVision?: string;
  // A key of `GRADIENTS`: the light behind the overview's cards.
  gradient?: string;
  lang?: string;
  window?: string;
  dateFormat?: string;
  hiddenTiles?: string[];
  hiddenTimeline?: string[];
  // Transactions never to offer on the timeline again.
  dismissedSuggestions?: string[];
  // Detected recurring expenses the reader said are not recurring.
  dismissedRecurring?: string[];
  sidebarCollapsed?: boolean;
  amountsHidden?: boolean;
  // A decimal string; the empty string takes it back.
  customMilestone?: string;
  // A key of `BENCHMARKS`.
  benchmark?: string;
  // Percentages only the browser reads, to lay out the overview's top row.
  overviewSplit?: number;
  // The newest What's new version the reader has opened or turned away.
  whatsNewSeen?: string;
}

/** A login's user and the password hash it was proved against, which `signIn` re-checks. */
export interface ProvedLogin {
  user: PublicUser;
  passwordHash: string;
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

/** The second factor in front of an irreversible act; an account without 2FA is asked for neither. */
export interface SecondFactorProof {
  code?: string;
  recoveryCode?: string;
}

/** "May I delete my own account?", asked before the confirmation dialog. */
export interface AccountDeletion {
  allowed: boolean;
  blockedBy?: 'demo' | 'lastAdmin';
  /** Allowed, but this is the instance's only real account: it will be left empty. */
  lastRealUser: boolean;
}

export interface TotpSetup {
  otpauthUrl: string;
  secret: string;
  qrDataUrl: string;
}

/** A code, or a password when no code can exist; the server decides which, from the stored secret. */
export interface TotpDisableProof {
  code?: string;
  password?: string;
}

/**
 * `secretReadable` is false only when the stored TOTP secret no longer decrypts (another
 * `SECRET_ENCRYPTION_KEY`), so the card never offers a code field no code can satisfy.
 */
export interface TotpStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
  secretReadable: boolean;
}

/** Wrong second-factor proofs an account may make before every further check waits. */
const SECOND_FACTOR_FREE_FAILURES = 10;
const SECOND_FACTOR_WINDOW_MS = 15 * 60_000;
const SECOND_FACTOR_MAX_WAIT_MS = 60 * 60_000;

@Injectable()
export class AuthService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AuthService.name);
  // Per account, whatever the address: only a caller who proved the password gets this far.
  private readonly secondFactorFailures = new Map<
    string,
    { count: number; lastAt: number; until: number; warned: boolean; escalated: boolean }
  >();

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly secrets: SecretCryptoService,
    private readonly mail: MailService,
  ) {}

  /**
   * Wraps recovery codes still stored as a bare SHA-256 in argon2id, in place: no cleartext
   * needed, so no code stops working, and a database copy no longer yields them. Idempotent.
   */
  async onApplicationBootstrap(): Promise<void> {
    try {
      const users = await this.db.orm.public.User.select('id', 'recoveryCodes').all();
      let wrapped = 0;
      for (const user of users) {
        const held = textList(user.recoveryCodes);
        if (!held.some(isBareDigest)) continue;
        const recoveryCodes = await Promise.all(
          held.map(async (stored) =>
            isBareDigest(stored)
              ? LEGACY_PREFIX + (await argon2.hash(stored, { type: argon2.argon2id }))
              : stored,
          ),
        );
        wrapped += await this.db.orm.public.User.where({ id: user.id }).updateAndCount({
          recoveryCodes,
        });
      }
      if (wrapped) this.logger.log(`Recovery codes of ${wrapped} account(s) wrapped in argon2id`);
    } catch (err) {
      if (!isDatabaseUnreachable(err)) throw err;
      this.logger.warn('Database unreachable at boot: legacy recovery codes wrapped next start');
    }
  }

  async register(dto: RegisterDto): Promise<PublicUser> {
    const email = dto.email.toLowerCase();
    const existing = await this.db.orm.public.User.where((u) =>
      or(u.email.eq(email), u.username.eq(dto.username)),
    ).first();
    if (existing) throw new ConflictException(msg('auth.identityTaken'));

    assertPasswordStrength(dto.password);

    const whatsNewSeen = readAppVersion(__dirname);
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const user = await this.db.transaction(async (tx) => {
      // The first real account becomes admin. The lock serialises sign-ups, or two at once
      // on a fresh instance would both count none.
      await lockSignUps(tx);
      const { realUsers } = await tx.orm.public.User.where({ isDemo: false }).aggregate((a) => ({
        realUsers: a.count(),
      }));
      return tx.orm.public.User.create({
        email,
        username: dto.username,
        passwordHash,
        role: realUsers === 0 ? 'admin' : 'user',
        // A new account has nothing to catch up on: it starts on the version it was made on.
        ...(whatsNewSeen ? { preferences: toJson({ whatsNewSeen }) } : {}),
      });
    });
    return this.toPublic(user);
  }

  async validateUser(dto: LoginDto): Promise<PublicUser> {
    return (await this.proveLogin(dto)).user;
  }

  /** The password and second factor checked, with the hash they were checked against. */
  async proveLogin(dto: LoginDto): Promise<ProvedLogin> {
    const user = await this.db.orm.public.User.where((u) =>
      or(u.email.eq(dto.identifier.toLowerCase()), u.username.eq(dto.identifier)),
    ).first();
    // A dummy hash for a missing user, so timing does not tell which accounts exist.
    const hash = user?.passwordHash ?? DUMMY_HASH;
    const ok = await argon2.verify(hash, dto.password).catch(() => false);
    if (!user || !ok || this.demoClosed(user)) {
      throw new UnauthorizedException(msg('auth.invalidCredentials'));
    }

    // Never tokens on the password alone; a missing and an invalid code answer alike.
    if (user.totpEnabled) {
      const offered = Boolean(dto.code || dto.recoveryCode);
      if (offered) this.countSecondFactorAttempt(user.id);
      const verdict = dto.code ? await this.checkUserTotp(user, dto.code) : 'wrong';
      const totpOk = verdict === 'ok';
      const recoveryOk =
        !totpOk && dto.recoveryCode
          ? await this.consumeRecoveryCode(user.id, dto.recoveryCode)
          : false;
      if (!totpOk && !recoveryOk) {
        if (offered) this.settleSecondFactor(user.id, false);
        // A spent code is told apart (the password is already proven), or a reader signing
        // in within the step of the code that enabled 2FA would think the app is set wrong.
        throw new UnauthorizedException(
          verdict === 'spent'
            ? { totpRequired: true, codeSpent: true, message: msg('auth.codeSpent') }
            : { totpRequired: true, message: msg('auth.codeRequired') },
        );
      }
      this.settleSecondFactor(user.id, true);
    }
    // A person typed the password, and the code when there is one: the relay's sign of life.
    await recordLifeSign(this.db, user.id, 'login');
    return { user: this.toPublic(user), passwordHash: user.passwordHash };
  }

  /** Opens the session a login proved, unless the password changed since it was proved. */
  async signIn(
    proved: ProvedLogin,
    userAgent: string | undefined,
    ip: string | undefined,
    persistent: boolean,
  ): Promise<TokenPair> {
    const userId = proved.user.id;
    const tokens = await underCredentialLock(this.db, userId, async (tx) =>
      (await passwordStillHeld(tx, userId, proved.passwordHash))
        ? this.mintTokens(tx, userId, userAgent, ip, persistent)
        : null,
    );
    if (!tokens) throw new UnauthorizedException(msg('auth.invalidCredentials'));
    return tokens;
  }

  /** `openedAt` is for a renewal, which continues its session: the row keeps the day it opened. */
  async issueTokens(
    userId: string,
    userAgent?: string,
    ip?: string,
    persistent = true,
    openedAt?: Date,
    familyId?: string,
  ): Promise<TokenPair> {
    return this.mintTokens(this.db, userId, userAgent, ip, persistent, openedAt, familyId);
  }

  private async mintTokens(
    q: Queryable,
    userId: string,
    userAgent?: string,
    ip?: string,
    persistent = true,
    openedAt?: Date,
    familyId?: string,
  ): Promise<TokenPair> {
    const now = new Date();
    const refreshToken = randomBytes(48).toString('hex');
    const refreshExpiresAt = this.refreshExpiry(now);
    const session = await q.orm.public.RefreshToken.select('id').create({
      userId,
      tokenHash: hashToken(refreshToken),
      expiresAt: refreshExpiresAt,
      userAgent: userAgent?.slice(0, 300) ?? null,
      ip: ip?.slice(0, 60) ?? null,
      createdAt: openedAt ?? now,
      lastUsedAt: openedAt ? now : null,
      persistent,
      familyId: familyId ?? null,
    });
    // `sid` lets `JwtAuthGuard` refuse the access token once its session is revoked.
    const accessToken = await this.jwt.signAsync({ sub: userId, sid: session.id });
    return { accessToken, refreshToken, refreshExpiresAt, persistent };
  }

  async listSessions(userId: string, currentToken?: string) {
    const currentHash = currentToken ? hashToken(currentToken) : null;
    const now = new Date();
    const rows = await this.db.orm.public.RefreshToken.where({ userId, revokedAt: null })
      .where((t) => t.expiresAt.gt(now))
      .orderBy((t) => t.createdAt.desc())
      .select('id', 'userAgent', 'ip', 'createdAt', 'lastUsedAt', 'expiresAt', 'tokenHash')
      .all();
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
    const revoked = await this.db.orm.public.RefreshToken.where({
      id,
      userId,
      revokedAt: null,
    }).updateAndCount({ revokedAt: new Date() });
    // Another's, already revoked or missing: one 404, so no device shows signed out that is not.
    if (revoked === 0) throw new NotFoundException(msg('auth.sessionNotFound'));
    await writeUser(this.db, userId, NO_PENDING_EMAIL);
  }

  async revokeOtherSessions(userId: string, currentToken?: string): Promise<void> {
    const held = await underCredentialLock(this.db, userId, async (tx) => {
      await tx.orm.public.RefreshToken.where({ userId, revokedAt: null })
        .with((q) => currentToken && q.where((t) => t.tokenHash.neq(hashToken(currentToken))))
        .updateAndCount({ revokedAt: new Date() });
      const relay = await endWhatASessionLeft(tx, userId);
      await writeUser(tx, userId, NO_PENDING_EMAIL);
      return relay;
    });
    await this.tellRelayHeld(userId, held);
  }

  /**
   * The owner is told that the relay holds, once the remedy has committed.
   */
  private async tellRelayHeld(
    userId: string,
    relay: { relativeName: string; relativeEmail: string } | null,
  ): Promise<void> {
    if (!relay) return;
    const user = await this.requireUser(userId);
    const locale = storedLocale(user);
    await this.mail
      .send(
        this.mail.compose(
          user.email,
          locale,
          msg('relay.heldSubject', locale),
          [msgWith('relay.heldBody', [relay.relativeName, relay.relativeEmail], locale)],
          {
            label: msg('relay.openApp', locale),
            url: `${this.config.get('WEB_ORIGIN', { infer: true })}/reglages/transmission`,
          },
        ),
      )
      .catch((err: unknown) => {
        this.logger.error(
          `Held relay notice for user ${userId} failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }

  // The demonstration's password is published, so its account opens only while the switch is on.
  private demoClosed(user: { isDemo: boolean }): boolean {
    return user.isDemo && !this.config.get('DEMO_SEED_ENABLED', { infer: true });
  }

  private refreshExpiry(from: Date = new Date()): Date {
    const days = this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });
    return new Date(from.getTime() + days * 86_400_000);
  }

  /**
   * Spend a refresh token for a rotated pair. One conditional write, so of several requests
   * carrying the same token exactly one succeeds.
   */
  async rotate(refreshToken: string): Promise<TokenPair> {
    const now = new Date();
    const record = await this.db.orm.public.RefreshToken.where({
      tokenHash: hashToken(refreshToken),
    })
      .include('user', (u) => u.select('isDemo'))
      .first();
    if (record?.user && this.demoClosed(record.user)) {
      throw new UnauthorizedException(msg('auth.invalidRefreshToken'));
    }
    if (!record) throw new UnauthorizedException(msg('auth.invalidRefreshToken'));
    // Under the credential lock, so a remedy's sweep never falls between the spend and the
    // successor's insert, where it could not see the successor.
    const tokens = await underCredentialLock(this.db, record.userId, async (tx) => {
      const spent = await tx.orm.public.RefreshToken.where({ id: record.id, revokedAt: null })
        .where((t) => t.expiresAt.gt(now))
        .updateAndCount({ revokedAt: now });
      if (spent === 0) {
        // Spent earlier than two tabs renewing together could explain: a copy of the cookie is
        // in other hands, so the session it was renewed into ends too.
        if (record.revokedAt && now.getTime() - record.revokedAt.getTime() > REUSE_GRACE_MS) {
          const family = record.familyId ?? record.id;
          await tx.orm.public.RefreshToken.where({ userId: record.userId, revokedAt: null })
            .where((t) => or(t.id.eq(family), t.familyId.eq(family)))
            .updateAndCount({ revokedAt: now });
          await tx.orm.public.User.where({ id: record.userId }).updateAndCount(NO_PENDING_EMAIL);
        }
        return null;
      }
      return this.mintTokens(
        tx,
        record.userId,
        record.userAgent ?? undefined,
        record.ip ?? undefined,
        record.persistent,
        record.createdAt,
        record.familyId ?? record.id,
      );
    });
    if (!tokens) throw new UnauthorizedException(msg('auth.invalidRefreshToken'));
    return tokens;
  }

  async revoke(refreshToken: string): Promise<void> {
    await this.db.orm.public.RefreshToken.where({
      tokenHash: hashToken(refreshToken),
      revokedAt: null,
    }).updateAndCount({ revokedAt: new Date() });
  }

  /** A fresh secret, stored encrypted and pending until a code confirms it. */
  async setupTotp(userId: string): Promise<TotpSetup> {
    const user = await this.requireUser(userId);
    // Or a session alone could re-point a live factor without the code `disableTotp` asks for.
    if (user.totpEnabled) throw new BadRequestException(msg('auth.totpAlreadyEnabled'));
    const secret = generateTotpSecret();
    const enc = this.secrets.encrypt(secret, secretContext.totp(userId));
    const count = await this.db.orm.public.User.where({
      id: userId,
      totpEnabled: false,
    }).updateAndCount({ totpSecret: JSON.stringify(enc) });
    if (!count) throw new BadRequestException(msg('auth.totpAlreadyEnabled'));
    const otpauthUrl = buildOtpauthUrl(user.username, secret);
    return { otpauthUrl, secret, qrDataUrl: await otpauthQrDataUrl(otpauthUrl) };
  }

  /** Turn 2FA on from a code on the pending secret; the recovery codes come back once, in clear. */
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
    // Only on the secret the code was checked against: a setup since then replaced it.
    const count = await this.db.orm.public.User.where({
      id: userId,
      totpEnabled: false,
      totpSecret: user.totpSecret,
    }).updateAndCount({
      totpEnabled: true,
      recoveryCodes: await hashRecoveryCodes(recoveryCodes),
      ...NO_PENDING_EMAIL,
    });
    if (!count) throw new ConflictException(msg('auth.totpSetupChanged'));
    return { recoveryCodes };
  }

  /**
   * Verify the code, then clear the secret and turn 2FA off. Only when the stored secret
   * does not decrypt (a restore under another key) does the password take the code's place:
   * decided from the row alone, verified in the holder's session, and the unreadable
   * secret leaves with the recovery codes.
   */
  async disableTotp(userId: string, proof: TotpDisableProof): Promise<void> {
    const user = await this.requireUser(userId);
    if (!user.totpEnabled) throw new BadRequestException(msg('auth.totpNotEnabled'));

    if (this.totpSecretIsLost(user)) {
      if (!proof.password) {
        throw new BadRequestException(msg('auth.totpSecretUnreadable'));
      }
      const ok = await argon2.verify(user.passwordHash, proof.password).catch(() => false);
      if (!ok) throw new UnauthorizedException(msg('auth.wrongPassword'));
    } else {
      if (proof.code) this.countSecondFactorAttempt(user.id);
      const verdict = proof.code ? await this.checkUserTotp(user, proof.code) : 'wrong';
      if (proof.code) this.settleSecondFactor(user.id, verdict === 'ok');
      if (verdict !== 'ok') throw new BadRequestException(codeRefusal(verdict));
    }

    await writeUser(this.db, userId, { totpSecret: null, totpEnabled: false, recoveryCodes: [] });
  }

  async totpStatus(userId: string): Promise<TotpStatus> {
    const user = await this.requireUser(userId);
    return {
      enabled: user.totpEnabled,
      recoveryCodesLeft: user.recoveryCodes.length,
      // The predicate `disableTotp` branches on, so the card offers what the route accepts.
      secretReadable: !this.totpSecretIsLost(user),
    };
  }

  /**
   * A fresh set of recovery codes, voiding the old one. Proved by the current second
   * factor: a recovery code is itself a complete proof, which a session alone must not mint.
   */
  async regenerateRecoveryCodes(
    userId: string,
    proof: SecondFactorProof,
  ): Promise<{ recoveryCodes: string[] }> {
    const user = await this.requireUser(userId);
    if (!user.totpEnabled) throw new BadRequestException(msg('auth.totpNotEnabled'));
    await this.requireSecondFactor(user, proof);
    const recoveryCodes = generateRecoveryCodes();
    await writeUser(this.db, userId, {
      recoveryCodes: await hashRecoveryCodes(recoveryCodes),
      ...NO_PENDING_EMAIL,
    });
    return { recoveryCodes };
  }

  /** Spends a matching recovery code; false when none matches or another request spent it first. */
  async consumeRecoveryCode(userId: string, code: string): Promise<boolean> {
    const user = await this.requireUser(userId);
    // Each stored form has its own salt, so every entry is checked.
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
    const { affectedRows } = await this.db.execute(
      this.db.raw.sql`
        UPDATE "User" SET "recoveryCodes" = array_remove("recoveryCodes", ${spent})
        WHERE id = ${userId} AND ${spent} = ANY("recoveryCodes")`
        .affectedCount()
        .build(),
    );
    return affectedRows === 1;
  }

  /** The password alone, for what outlives a session without handing out an account-wide key. */
  async requirePassword(userId: string, password: string): Promise<void> {
    const user = await this.requireUser(userId);
    const ok = await argon2.verify(user.passwordHash, password).catch(() => false);
    if (!ok) throw new UnauthorizedException(msg('auth.wrongPassword'));
  }

  /** The password, then the second factor: a wrong password never spends a recovery code. */
  async requireOwner(
    userId: string,
    password: string,
    proof: SecondFactorProof,
  ): Promise<{ passwordHash: string }> {
    const user = await this.requireUser(userId);
    const ok = await argon2.verify(user.passwordHash, password).catch(() => false);
    if (!ok) throw new UnauthorizedException(msg('auth.wrongPassword'));
    await this.requireSecondFactor(user, proof);
    return { passwordHash: user.passwordHash };
  }

  /**
   * Refuse unless the second factor is satisfied, asking nothing of an account without one;
   * a recovery code counts and is spent. Refusals are told apart, unlike `validateUser`'s:
   * the caller already holds a session and a proven password, so secrecy buys nothing.
   */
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
    if (!proof.code && !proof.recoveryCode) {
      throw new UnauthorizedException(msg('auth.codeRequired'));
    }
    this.countSecondFactorAttempt(user.id);

    const verdict = proof.code
      ? await this.checkUserTotp(user, proof.code)
      : (await this.consumeRecoveryCode(user.id, proof.recoveryCode!))
        ? 'ok'
        : 'recoveryRefused';
    this.settleSecondFactor(user.id, verdict === 'ok');
    if (verdict === 'ok') return;
    // Spent and never-issued recovery codes read alike: a used code leaves no hash to recognise.
    throw new UnauthorizedException(
      verdict === 'recoveryRefused' ? msg('auth.recoveryCodeSpent') : codeRefusal(verdict),
    );
  }

  /**
   * Failures short of the free ones are forgotten after a quiet window. Once an account has
   * been made to wait, each quiet window only takes one failure off, so a guesser who pauses
   * to outwait the delay meets a longer one, not a fresh set of free guesses.
   */
  private secondFactorHold(userId: string) {
    const held = this.secondFactorFailures.get(userId);
    if (!held) return undefined;
    const quiet = Date.now() - Math.max(held.lastAt, held.until);
    if (quiet <= SECOND_FACTOR_WINDOW_MS) return held;
    if (!held.escalated) {
      this.secondFactorFailures.delete(userId);
      return undefined;
    }
    const windows = Math.floor(quiet / SECOND_FACTOR_WINDOW_MS);
    held.count -= windows;
    held.lastAt = Date.now() - (quiet % SECOND_FACTOR_WINDOW_MS);
    held.until = 0;
    if (held.count <= 0) {
      this.secondFactorFailures.delete(userId);
      return undefined;
    }
    return held;
  }

  /**
   * Counted before the code is checked, so guesses sent together cannot outrun the count.
   * Past the free ones, each attempt doubles the wait, from a minute up to an hour.
   */
  private countSecondFactorAttempt(userId: string): void {
    const now = Date.now();
    const held = this.secondFactorHold(userId) ?? {
      count: 0,
      lastAt: 0,
      until: 0,
      warned: false,
      escalated: false,
    };
    if (held.until > now) {
      const wait = formatRetryDelay(Math.ceil((held.until - now) / 1000));
      throw new HttpException(
        msgWith('throttle.tooManyAttempts', wait),
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    held.count += 1;
    held.lastAt = now;
    const over = held.count - SECOND_FACTOR_FREE_FAILURES;
    if (over >= 0) {
      held.escalated = true;
      held.until = now + Math.min(60_000 * 2 ** over, SECOND_FACTOR_MAX_WAIT_MS);
    }
    this.secondFactorFailures.set(userId, held);
  }

  private settleSecondFactor(userId: string, ok: boolean): void {
    const held = this.secondFactorFailures.get(userId);
    if (ok) this.secondFactorFailures.delete(userId);
    else if (held && !held.warned && held.count >= SECOND_FACTOR_FREE_FAILURES) {
      held.warned = true;
      void this.warnOfSecondFactorGuesses(userId);
    }
  }

  /** Once a burst: the holder learns that someone who knows the password is guessing codes. */
  private async warnOfSecondFactorGuesses(userId: string): Promise<void> {
    try {
      const user = await this.db.orm.public.User.where({ id: userId })
        .select('email', 'preferences')
        .first();
      if (!user) return;
      const locale = storedLocale(user);
      await this.mail.send(
        this.mail.compose(user.email, locale, msg('mail.secondFactorGuessesSubject', locale), [
          msgWith('mail.secondFactorGuessesBody', String(SECOND_FACTOR_FREE_FAILURES), locale),
        ]),
      );
    } catch (err) {
      this.logger.error(
        `Second-factor guess notice for user ${userId} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Verify a code against the stored secret, refusing replay: `totpLastStep` is a watermark
   * every accepted code advances, so a code read over a shoulder cannot be used again.
   */
  private async checkUserTotp(
    user: { id: string; totpSecret: string | null; totpLastStep: number | null },
    code: string,
  ): Promise<'ok' | 'spent' | 'wrong'> {
    const secret = this.readTotpSecret(user);
    if (secret === null) return 'wrong';
    const { valid, timeStep } = checkTotpCode(secret, code, user.totpLastStep);
    if (!valid) return checkTotpCode(secret, code).valid ? 'spent' : 'wrong';
    // Raised only from below, so of two requests carrying one code the second is a replay.
    const count = await this.db.orm.public.User.where({ id: user.id })
      .where((u) => or(u.totpLastStep.isNull(), u.totpLastStep.lt(timeStep)))
      .updateAndCount({ totpLastStep: timeStep });
    return count === 1 ? 'ok' : 'spent';
  }

  /** The stored secret in clear, or null: nothing stored, or stored under another key. */
  private readTotpSecret(user: { id: string; totpSecret: string | null }): string | null {
    if (!user.totpSecret) return null;
    try {
      return this.secrets.decrypt(
        JSON.parse(user.totpSecret) as EncryptedSecret,
        secretContext.totp(user.id),
      );
    } catch {
      return null;
    }
  }

  /**
   * The one fact that lets a password stand in for a code: 2FA on, a secret stored, and it
   * does not decrypt. Read from the row only, so no request can ask for it. A missing
   * secret is a broken invariant, not a way around 2FA.
   */
  private totpSecretIsLost(user: {
    id: string;
    totpEnabled: boolean;
    totpSecret: string | null;
  }): boolean {
    if (!user.totpEnabled || user.totpSecret === null) return false;
    return this.readTotpSecret(user) === null;
  }

  /**
   * The row the access token names. A token can outlive its account (a restored backup),
   * and that is a 401 with the guard's marker, read like an expired token, not a 500.
   */
  async requireUser(userId: string) {
    const user = await this.db.orm.public.User.where({ id: userId }).first();
    if (!user) throw sessionUserGone();
    return { ...user, recoveryCodes: textList(user.recoveryCodes) };
  }

  async me(userId: string): Promise<PublicUser> {
    const user = await this.requireUser(userId);
    return this.toPublic(user);
  }

  /**
   * A new email address is where the next reset link goes, so it asks for the password and
   * the second factor, and replaces the old one only once its mailed link is opened.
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
    const asked = dto.email?.toLowerCase();
    const email = asked !== undefined && asked !== current.email ? asked : undefined;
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
    const changes = {
      ...(dto.username !== undefined ? { username: dto.username } : {}),
      // Empty string clears the name.
      ...(dto.firstName !== undefined ? { firstName: dto.firstName || null } : {}),
      ...(dto.lastName !== undefined ? { lastName: dto.lastName || null } : {}),
      ...(dto.avatarIcon !== undefined ? { avatarIcon: dto.avatarIcon } : {}),
      ...(dto.avatarColor !== undefined ? { avatarColor: dto.avatarColor } : {}),
      ...(token && email
        ? {
            pendingEmail: email,
            emailTokenHash: hashToken(token),
            emailTokenExpiresAt: new Date(Date.now() + LINK_TTL_MS),
          }
        : {}),
    };
    // An address asked for under a password the owner has since changed would outlive
    // `NO_PENDING_EMAIL`, which the change wrote before this write.
    const user = email
      ? await underCredentialLock(this.db, userId, async (tx) => {
          if (!(await passwordStillHeld(tx, userId, current.passwordHash))) {
            throw new UnauthorizedException(msg('auth.wrongPassword'));
          }
          return writeUser(tx, userId, changes);
        })
      : await writeUser(this.db, userId, changes);
    if (token && email) {
      const url = `${this.config.get('WEB_ORIGIN', { infer: true })}/confirmer-adresse?token=${token}`;
      this.sendLink('email', user.username, email, url);
    }
    return this.toPublic(user);
  }

  /** Make the pending address the account's own, from the link that was mailed to it. */
  async confirmEmail(token: string): Promise<void> {
    const user = await this.db.orm.public.User.where({ emailTokenHash: hashToken(token) })
      .where((u) => u.emailTokenExpiresAt.gt(new Date()))
      .first();
    if (!user?.pendingEmail) throw new GoneException(msg('auth.emailLinkInvalid'));
    await this.refuseTakenIdentity(user.id, user.pendingEmail);
    // On the link just read: a remediation since then has taken it back.
    const count = await this.db.orm.public.User.where({
      id: user.id,
      emailTokenHash: user.emailTokenHash,
    })
      .where((u) => u.emailTokenExpiresAt.gt(new Date()))
      .updateAndCount({
        email: user.pendingEmail,
        pendingEmail: null,
        emailTokenHash: null,
        emailTokenExpiresAt: null,
        // A reset link already sent went to the address being left.
        resetTokenHash: null,
        resetTokenExpiresAt: null,
      });
    if (!count) throw new GoneException(msg('auth.emailLinkInvalid'));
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
    return this.toPublic(await writeUser(this.db, userId, NO_PENDING_EMAIL));
  }

  private async refuseTakenIdentity(userId: string, email?: string, username?: string) {
    if (!email && !username) return;
    const clash = await this.db.orm.public.User.where((u) => u.id.neq(userId))
      .where((u) =>
        or(...(email ? [u.email.eq(email)] : []), ...(username ? [u.username.eq(username)] : [])),
      )
      .first();
    if (clash) throw new ConflictException(msg('auth.identityTaken'));
  }

  /**
   * Whether this account may delete itself. The last administrator is refused while other
   * real people use the instance, since they would lose administration; the sole real
   * account is only warned. The demo account is not counted.
   */
  async accountDeletion(userId: string): Promise<AccountDeletion> {
    const user = await this.db.orm.public.User.where({ id: userId })
      .select('role', 'isDemo')
      .first();
    if (!user) throw sessionUserGone();
    if (user.isDemo) return { allowed: false, blockedBy: 'demo', lastRealUser: false };
    const { others } = await this.db.orm.public.User.where({ isDemo: false })
      .where((u) => u.id.neq(userId))
      .aggregate((a) => ({ others: a.count() }));
    if (others === 0) return { allowed: true, lastRealUser: true };
    if (user.role === 'admin') {
      const { admins } = await this.db.orm.public.User.where({
        role: 'admin',
        isDemo: false,
      }).aggregate((a) => ({ admins: a.count() }));
      if (admins <= 1) return { allowed: false, blockedBy: 'lastAdmin', lastRealUser: false };
    }
    return { allowed: true, lastRealUser: false };
  }

  /**
   * Delete the account and all its data. The password goes first: checking a recovery code
   * spends it, and a wrong password must not burn one.
   */
  async deleteAccount(
    userId: string,
    password: string,
    proof: SecondFactorProof = {},
  ): Promise<void> {
    const user = await this.requireUser(userId);
    // Refused before the password is even looked at.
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
    // The key is read before it goes with the rest; the bank keeps a consent until told otherwise.
    const closeBank = await bankSessionsCloser(
      this.db,
      this.secrets,
      userId,
      bankSessionsOf(await this.db.orm.public.Account.where({ userId }).all()),
    );
    await this.db.transaction(async (tx) => {
      // The counts above are advisory. Under the sign-up lock an account opened since is counted,
      // and the locked admin read stops two administrators leaving at once.
      await lockSignUps(tx);
      const { others } = await tx.orm.public.User.where({ isDemo: false })
        .where((u) => u.id.neq(userId))
        .aggregate((a) => ({ others: a.count() }));
      if (others > 0) await refuseLastAdmin(tx, userId, 'auth.lastAdminSelfDelete');
      // Every user-scoped relation cascades on delete.
      if (!(await tx.orm.public.User.where({ id: userId }).deleteFirst())) throw sessionUserGone();
    });
    await closeBank();
  }

  /** Answers whether the session it was asked from wanted to be remembered. */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    currentToken?: string,
    proof: SecondFactorProof = {},
  ): Promise<boolean> {
    const user = await this.requireUser(userId);
    const ok = await argon2.verify(user.passwordHash, currentPassword).catch(() => false);
    if (!ok) throw new UnauthorizedException(msg('auth.wrongCurrentPassword'));
    // A stolen session that knows the password must not lock the owner out on its own.
    await this.requireSecondFactor(user, proof);
    // Only after the current password: an unproven caller must not spend the expensive check.
    assertPasswordStrength(newPassword);
    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    const { session, held } = await underCredentialLock(this.db, userId, async (tx) => {
      await writeUser(tx, userId, {
        // A pending reset link is another way in, so it ends with the old password.
        passwordHash,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
        ...NO_PENDING_EMAIL,
      });
      const session = currentToken
        ? await tx.orm.public.RefreshToken.where({ userId, tokenHash: hashToken(currentToken) })
            .select('persistent')
            .first()
        : null;
      // Revoke every session so a compromised password cannot linger.
      await tx.orm.public.RefreshToken.where({ userId, revokedAt: null }).updateAndCount({
        revokedAt: new Date(),
      });
      return { session, held: await endWhatASessionLeft(tx, userId) };
    });
    await this.tellRelayHeld(userId, held);
    return session?.persistent ?? false;
  }

  /**
   * Mint a single-use reset link, mailed or else logged for the admin. Never reveals whether
   * the identifier exists, never resets the demo account.
   */
  async requestPasswordReset(identifier: string): Promise<void> {
    const id = identifier.trim();
    if (!id) return;
    const user = await this.db.orm.public.User.where({ isDemo: false })
      .where((u) => or(u.email.eq(id.toLowerCase()), u.username.eq(id)))
      .first();
    if (!user) return;
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + LINK_TTL_MS);
    // Bound to the address it is mailed to: a confirmed email change in between voids the link.
    const stamped = await this.db.orm.public.User.where({
      id: user.id,
      email: user.email,
    }).updateAndCount({
      resetTokenHash: hashToken(token),
      resetTokenExpiresAt: expiresAt,
    });
    // Deleted or moved to another address since it was read: answered like an unknown identifier.
    if (!stamped) return;
    const url = `${this.config.get('WEB_ORIGIN', { infer: true })}/reinitialiser?token=${token}`;
    this.sendLink('reset', user.username, user.email, url);
  }

  /**
   * Not awaited: a known address answering as slowly as the mail server would tell an
   * enumerator it exists. Whenever the mail cannot go, the link goes to the log.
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

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const user = await this.db.orm.public.User.where({ resetTokenHash: hashToken(token) })
      .where((u) => u.resetTokenExpiresAt.gt(new Date()))
      .first();
    // 410, not 400, so the screen tells an expired link from a weak password.
    if (!user) throw new GoneException(msg('auth.resetLinkInvalid'));
    // After the token, which proves the asker, as in `changePassword`.
    assertPasswordStrength(newPassword);
    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    const held = await underCredentialLock(this.db, user.id, async (tx) => {
      // The token read above, so a link spent twice, or after a remedy cleared it, writes nothing.
      const reset = await tx.orm.public.User.where({
        id: user.id,
        resetTokenHash: user.resetTokenHash,
      }).updateAndCount({
        passwordHash,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
        ...NO_PENDING_EMAIL,
      });
      if (!reset) return 'gone' as const;
      // Revoke every session so old credentials cannot linger.
      await tx.orm.public.RefreshToken.where({
        userId: user.id,
        revokedAt: null,
      }).updateAndCount({ revokedAt: new Date() });
      return endWhatASessionLeft(tx, user.id);
    });
    if (held === 'gone') throw new GoneException(msg('auth.resetLinkInvalid'));
    await this.tellRelayHeld(user.id, held);
  }

  async findDemoUser(): Promise<PublicUser | null> {
    const user = await this.db.orm.public.User.where({ isDemo: true }).first();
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
      preferences: displayPreferences(user.preferences),
    };
  }

  /**
   * Merge into what is stored, so a second tab's change survives. Unsent keys are dropped
   * first: the transforming pipe materialises every optional field as `undefined`.
   */
  async updatePreferences(userId: string, patch: UserPreferences): Promise<PublicUser> {
    const user = await this.requireUser(userId);
    const current = (user.preferences as UserPreferences | null) ?? {};
    const sent = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const merged = { ...current, ...sent };
    return this.toPublic(await writeUser(this.db, userId, { preferences: toJson(merged) }));
  }
}

/**
 * What every page receives. The notification settings are read by their own route: they hold
 * an address the server calls and are no display preference.
 */
function displayPreferences(stored: unknown): UserPreferences {
  const { notifications: _, ...rest } = (stored as Record<string, unknown> | null) ?? {};
  return rest as UserPreferences;
}

/** See `AuthService.requireUser`: a session whose account is gone is over, not broken. */
export function sessionUserGone(): UnauthorizedException {
  return new UnauthorizedException({ message: msg('auth.sessionUserGone'), code: SESSION_401 });
}

/**
 * The row after `data`. One deleted since it was read is an account gone under its session,
 * answered as `requireUser` answers it.
 */
async function writeUser(db: Queryable, id: string, data: MutationUpdateInput<Contract, 'User'>) {
  const user = await db.orm.public.User.where({ id }).updateFirst(data);
  if (!user) throw sessionUserGone();
  return user;
}

/**
 * What a stolen session could leave behind and outlive the remedy that ends it: an API key,
 * and a relay pointed at another address. The keys go; the relay waits for its owner, who
 * is answered with it to be told.
 */
async function endWhatASessionLeft(q: Queryable, userId: string) {
  await revokeEveryKey(q, userId);
  return holdRelay(q, userId);
}

/** Sign-ups and self-deletions, one at a time: each counts the real accounts. */
async function lockSignUps(tx: Tx): Promise<void> {
  await tx.execute(
    tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext('badlen:register'))`.affectedCount().build(),
  );
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const LINK_TTL_MS = 60 * 60 * 1000;
// Two tabs whose access token lapsed together renew with the same cookie, and one loses.
const REUSE_GRACE_MS = 30_000;

// An address change was asked for under the password and the sessions of its day: what ends those ends it.
const NO_PENDING_EMAIL = { pendingEmail: null, emailTokenHash: null, emailTokenExpiresAt: null };

// No 0/o, 1/l/i, to avoid transcription errors.
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const RECOVERY_CODE_COUNT = 10;
const RECOVERY_GROUP_LEN = 4;
const RECOVERY_GROUPS = 2;

function hashRecoveryCodes(codes: string[]): Promise<string[]> {
  return Promise.all(codes.map((c) => hashRecoveryCode(c)));
}

/** Readable one-time recovery codes like "abcd-2345". */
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
 * argon2id, like the password: a code is 2^39.6, a GPU-minute against an unsalted digest.
 * Not keyed by `SECRET_ENCRYPTION_KEY`: a recovery code is the way into an account whose
 * TOTP secret no longer opens, and needing the lost key would close that door too.
 */
export async function hashRecoveryCode(code: string): Promise<string> {
  return argon2.hash(normalizeRecoveryCode(code), { type: argon2.argon2id });
}

/** The legacy stored form: the bare SHA-256 of the code. */
const isBareDigest = (stored: string) => /^[0-9a-f]{64}$/.test(stored);

/** The form `onApplicationBootstrap` wraps a bare digest into: argon2id over that digest. */
const LEGACY_PREFIX = 'sha256+';

/** Whether `stored` is the stored form of `code`; a bare digest from an old restore still counts. */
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
 * Whether a link on this origin is one the reader can follow. `PUBLIC_URL` defaults to
 * localhost, and a mailed link to the reader's own machine is worse than a logged one.
 */
export function readerCanOpen(origin: string): boolean {
  const host = URL.parse(origin)?.hostname;
  return host !== undefined && !/^(localhost|127(\.\d+){1,3}|0\.0\.0\.0|\[::1?\])$/i.test(host);
}

// An argon2id hash of a random string, to equalize timing for unknown users.
const DUMMY_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHRzb21lc2FsdA$RdescudvJCsgt3ub+b+dWRWJTmaOWTMHu2AjbUesqFo';

/** What a refused code is told: a right code already used is not a wrong one. */
const codeRefusal = (verdict: 'spent' | 'wrong') =>
  msg(verdict === 'spent' ? 'auth.codeSpent' : 'auth.invalidCode');
