import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService, type EncryptedSecret } from '../crypto/secret-crypto.service';
import type { AppConfig } from '../config/configuration';
import type { RegisterDto, LoginDto } from './dto';
import { buildOtpauthUrl, generateTotpSecret, otpauthQrDataUrl, verifyTotpCode } from './totp';
import { msg } from '../common/errors';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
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
  lang?: string;
  window?: string;
  dateFormat?: string;
  hiddenTiles?: string[];
  sidebarCollapsed?: boolean;
  amountsHidden?: boolean;
}

export interface PublicUser {
  id: string;
  email: string;
  username: string;
  firstName: string | null;
  lastName: string | null;
  role: string;
  isDemo: boolean;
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

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly secrets: SecretCryptoService,
  ) {}

  async register(dto: RegisterDto): Promise<PublicUser> {
    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ email: dto.email }, { username: dto.username }] },
    });
    if (existing) throw new ConflictException(msg('auth.identityTaken'));

    // The very first real (non-demo) account owns the instance: it becomes admin.
    const realUsers = await this.prisma.user.count({ where: { isDemo: false } });
    const role = realUsers === 0 ? 'admin' : 'user';
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const user = await this.prisma.user.create({
      data: { email: dto.email, username: dto.username, passwordHash, role },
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
    if (!user || !ok) throw new UnauthorizedException(msg('auth.invalidCredentials'));

    // Second factor. When 2FA is on we never issue tokens on the password alone.
    // A missing and an invalid code return the same body so neither is distinguishable.
    if (user.totpEnabled) {
      const totpOk = dto.code ? this.checkUserTotp(user.totpSecret, dto.code) : false;
      // A recovery code is a one-time fallback when the authenticator is unavailable.
      const recoveryOk =
        !totpOk && dto.recoveryCode
          ? await this.consumeRecoveryCode(user.id, dto.recoveryCode)
          : false;
      if (!totpOk && !recoveryOk) {
        throw new UnauthorizedException({ totpRequired: true, message: msg('auth.codeRequired') });
      }
    }
    return this.toPublic(user);
  }

  async issueTokens(userId: string, userAgent?: string, ip?: string): Promise<TokenPair> {
    const accessToken = await this.jwt.signAsync({ sub: userId });

    const refreshToken = randomBytes(48).toString('hex');
    const refreshExpiresAt = new Date(
      Date.now() + this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true }) * 86_400_000,
    );
    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: hashToken(refreshToken),
        expiresAt: refreshExpiresAt,
        userAgent: userAgent?.slice(0, 300) ?? null,
        ip: ip?.slice(0, 60) ?? null,
      },
    });
    return { accessToken, refreshToken, refreshExpiresAt };
  }

  async listSessions(userId: string, currentToken?: string) {
    const currentHash = currentToken ? hashToken(currentToken) : null;
    const rows = await this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        userAgent: true,
        ip: true,
        createdAt: true,
        expiresAt: true,
        tokenHash: true,
      },
    });
    return rows.map((r) => ({
      id: r.id,
      userAgent: r.userAgent,
      ip: r.ip,
      createdAt: r.createdAt,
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
    // answered a success; the security page then showed a device as signed out that
    // was not. They now answer the same 404, which is the truthful one.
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
  }

  /** Validate a refresh token, revoke it, and issue a rotated pair. */
  async rotate(refreshToken: string): Promise<TokenPair> {
    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
    });
    if (!record || record.revokedAt || record.expiresAt < new Date()) {
      throw new UnauthorizedException(msg('auth.invalidRefreshToken'));
    }
    await this.prisma.refreshToken.update({
      where: { id: record.id },
      data: { revokedAt: new Date() },
    });
    return this.issueTokens(record.userId, record.userAgent ?? undefined, record.ip ?? undefined);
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
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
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
  async enableTotp(userId: string, code: string): Promise<{ recoveryCodes: string[] }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.totpEnabled) throw new BadRequestException(msg('auth.totpAlreadyEnabled'));
    if (!user.totpSecret) throw new BadRequestException(msg('auth.totpNoPendingSetup'));
    if (!this.checkUserTotp(user.totpSecret, code)) {
      throw new BadRequestException(msg('auth.invalidCode'));
    }
    const recoveryCodes = generateRecoveryCodes();
    await this.prisma.user.update({
      where: { id: userId },
      data: { totpEnabled: true, recoveryCodes: recoveryCodes.map(hashRecoveryCode) },
    });
    return { recoveryCodes };
  }

  /** Verify the code, then clear the secret and turn 2FA off. */
  async disableTotp(userId: string, code: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.totpEnabled) throw new BadRequestException(msg('auth.totpNotEnabled'));
    if (!this.checkUserTotp(user.totpSecret, code)) {
      throw new BadRequestException(msg('auth.invalidCode'));
    }
    await this.prisma.user.update({
      where: { id: userId },
      // Clearing 2FA also voids any leftover recovery codes.
      data: { totpSecret: null, totpEnabled: false, recoveryCodes: [] },
    });
  }

  async totpStatus(userId: string): Promise<{ enabled: boolean; recoveryCodesLeft: number }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    return { enabled: user.totpEnabled, recoveryCodesLeft: user.recoveryCodes.length };
  }

  /** Mint a fresh set of recovery codes for an enabled account, invalidating the old set. */
  async regenerateRecoveryCodes(userId: string): Promise<{ recoveryCodes: string[] }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.totpEnabled) throw new BadRequestException(msg('auth.totpNotEnabled'));
    const recoveryCodes = generateRecoveryCodes();
    await this.prisma.user.update({
      where: { id: userId },
      data: { recoveryCodes: recoveryCodes.map(hashRecoveryCode) },
    });
    return { recoveryCodes };
  }

  /**
   * Hash the supplied code and, if it matches a stored recovery code, remove it
   * (one-time use) and return true. Returns false when no code matches.
   */
  async consumeRecoveryCode(userId: string, code: string): Promise<boolean> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const target = hashRecoveryCode(code);
    const remaining = user.recoveryCodes.filter((h) => h !== target);
    if (remaining.length === user.recoveryCodes.length) return false;
    await this.prisma.user.update({
      where: { id: userId },
      data: { recoveryCodes: remaining },
    });
    return true;
  }

  /**
   * Refuse unless the account's second factor is satisfied, and ask nothing at all of an
   * account that has none. Consumes the recovery code when one is what proved it.
   *
   * A password proves somebody knew a secret once. It may have been read over a shoulder,
   * reused on a site since breached, or sitting in a dump for months. A second factor
   * proves somebody is here now, which is the only thing worth proving in front of an act
   * that cannot be undone: the loss has no recourse, so the check has to be about the
   * present rather than about the past. That is what this guards, and why it guards the
   * erasure and the account deletion and not, say, a rename.
   *
   * Three decisions, each of which could reasonably have gone the other way.
   *
   * **Nothing is asked of an account without 2FA.** A self-hosted instance often holds one
   * person who never turned the second factor on, and refusing them the erasure of their
   * own data would be a defect wearing the costume of a precaution. So this returns
   * silently when `totpEnabled` is false and those readers meet exactly the password they
   * met before. The protection is worth what the reader chose to make it worth.
   *
   * **Recovery codes count.** A lost phone must not lock somebody out of their own data,
   * and the alternative is a reader who cannot erase an account they no longer want. It is
   * `consumeRecoveryCode`, the sign-in screen's own path, so there is one story about what
   * a recovery code is and not two.
   *
   * **The refusals are told apart, and here is where this departs from the sign-in
   * screen.** `validateUser` answers a missing and an invalid code identically on purpose:
   * there, whoever is typing may hold a stolen password and nothing else, and every
   * distinction handed back is one they can search. Here they already hold a valid session
   * and have already been told the password was right, so a single "failed" buys no
   * secrecy and costs the honest reader the ability to know what to retype. Wrong
   * password, wrong code and a recovery code that no longer exists therefore say three
   * different things.
   */
  async requireSecondFactor(
    user: { id: string; totpEnabled: boolean; totpSecret: string | null },
    proof: SecondFactorProof,
  ): Promise<void> {
    if (!user.totpEnabled) return;

    if (proof.code) {
      if (this.checkUserTotp(user.totpSecret, proof.code)) return;
      throw new UnauthorizedException(msg('auth.invalidCode'));
    }

    if (proof.recoveryCode) {
      if (await this.consumeRecoveryCode(user.id, proof.recoveryCode)) return;
      // Spent and never-issued get the same sentence, and honestly so: only the hashes of
      // the codes still standing are kept, so a used one leaves nothing behind to be
      // recognised by. The message says both rather than picking one and being wrong.
      throw new UnauthorizedException(msg('auth.recoveryCodeSpent'));
    }

    throw new UnauthorizedException(msg('auth.codeRequired'));
  }

  /** Decrypt the stored secret (JSON EncryptedSecret) and verify a code against it. */
  private checkUserTotp(storedSecret: string | null, code: string): boolean {
    if (!storedSecret) return false;
    let secret: string;
    try {
      secret = this.secrets.decrypt(JSON.parse(storedSecret) as EncryptedSecret);
    } catch {
      return false;
    }
    return verifyTotpCode(secret, code);
  }

  async me(userId: string): Promise<PublicUser> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    return this.toPublic(user);
  }

  async updateProfile(
    userId: string,
    dto: { email?: string; username?: string; firstName?: string; lastName?: string },
  ): Promise<PublicUser> {
    if (dto.email || dto.username) {
      const clash = await this.prisma.user.findFirst({
        where: {
          id: { not: userId },
          OR: [
            ...(dto.email ? [{ email: dto.email }] : []),
            ...(dto.username ? [{ username: dto.username }] : []),
          ],
        },
      });
      if (clash) throw new ConflictException(msg('auth.identityTaken'));
    }
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        email: dto.email,
        username: dto.username,
        // Empty string clears the name.
        ...(dto.firstName !== undefined ? { firstName: dto.firstName || null } : {}),
        ...(dto.lastName !== undefined ? { lastName: dto.lastName || null } : {}),
      },
    });
    return this.toPublic(user);
  }

  /**
   * Whether this account may delete itself, and what the reader should be told.
   *
   * The last administrator is refused while other real people still use the
   * instance, because the loss falls on *their* access and not on the one
   * clicking: they would be left with no administration at all until someone
   * restarted the API, and then with an administrator promoted behind their back.
   * A warning is the honest answer only when the person deciding is the only one
   * harmed, which is exactly the case of the sole real account: nobody is left
   * behind and emptying one's own instance is one's own business.
   *
   * The demonstration account is not a real user anywhere in this count, the same
   * convention the promotion at boot already follows.
   */
  async accountDeletion(userId: string): Promise<AccountDeletion> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { role: true, isDemo: true },
    });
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
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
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
    // Every user-scoped relation cascades on delete.
    await this.prisma.user.delete({ where: { id: userId } });
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const ok = await argon2.verify(user.passwordHash, currentPassword).catch(() => false);
    if (!ok) throw new UnauthorizedException(msg('auth.wrongCurrentPassword'));
    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash } });
    // Revoke every other session so a compromised password can't linger.
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * Start a password reset: mint a single-use token for the matching account and
   * surface it as a link. Never reveals whether the identifier exists (no
   * enumeration) and never resets the demo account. Without an email provider
   * configured (self-host default), the link is written to the server logs so the
   * admin, who has server access, can retrieve it.
   */
  async requestPasswordReset(identifier: string): Promise<void> {
    const id = identifier.trim();
    if (!id) return;
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ email: id }, { username: id }], isDemo: false },
    });
    if (!user) return;
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { resetTokenHash: hashToken(token), resetTokenExpiresAt: expiresAt },
    });
    const origin = this.config.get('WEB_ORIGIN', { infer: true });
    const url = `${origin}/reinitialiser?token=${token}`;
    // TODO: send by email when an SMTP provider is configured. For now, log it.
    this.logger.warn(`Password reset link for "${user.username}" (valid 1h): ${url}`);
  }

  /** Complete a password reset with a valid, unexpired token. */
  async resetPassword(token: string, newPassword: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { resetTokenHash: hashToken(token), resetTokenExpiresAt: { gt: new Date() } },
    });
    if (!user) throw new BadRequestException(msg('auth.resetLinkInvalid'));
    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, resetTokenHash: null, resetTokenExpiresAt: null },
    });
    // Revoke every session so old credentials can't linger after a reset.
    await this.prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** The read-only demonstration user, if one has been seeded. */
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
    role: string;
    isDemo: boolean;
    preferences?: unknown;
  }): PublicUser {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      isDemo: user.isDemo,
      // The column is JSON, so anything could be in it; an object or nothing.
      preferences: (user.preferences as UserPreferences | null) ?? {},
    };
  }

  /**
   * Merge preferences into whatever is stored, rather than replacing: the client sends
   * the one key that changed, and a second tab that changed another key must not have its
   * choice dropped on the next write.
   *
   * The keys the caller did not send are dropped before merging, and that is the whole
   * point: the global pipe runs with `transform: true`, so the body goes through
   * `plainToInstance`, which materialises every optional field the DTO declares as a
   * property holding `undefined`. Those properties are present, so a plain spread
   * overwrites the stored value with nothing, and the JSON column then loses the key
   * altogether since `JSON.stringify` drops it. `{ themeMode: 'dark' }` used to wipe
   * every other preference. Filtering here rather than at the pipe keeps the guarantee
   * with the method that promises it, whatever calls it and however the body arrived.
   */
  async updatePreferences(userId: string, patch: UserPreferences): Promise<PublicUser> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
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

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// Password reset tokens are short-lived: one hour from request.
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

// --- Recovery (backup) codes ---

// Unambiguous lowercase alphabet: no 0/o, 1/l/i to avoid transcription errors.
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const RECOVERY_CODE_COUNT = 10;
const RECOVERY_GROUP_LEN = 4;
const RECOVERY_GROUPS = 2;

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

/** Normalize (drop dashes/whitespace, lowercase) then SHA-256 a recovery code for storage/lookup. */
export function hashRecoveryCode(code: string): string {
  const normalized = code.toLowerCase().replace(/[^a-z0-9]/g, '');
  return createHash('sha256').update(normalized).digest('hex');
}

// Precomputed argon2id hash of a random string, used to equalize timing for unknown users.
const DUMMY_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHRzb21lc2FsdA$RdescudvJCsgt3ub+b+dWRWJTmaOWTMHu2AjbUesqFo';
