import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService, type EncryptedSecret } from '../crypto/secret-crypto.service';
import type { AppConfig } from '../config/configuration';
import type { RegisterDto, LoginDto } from './dto';
import { buildOtpauthUrl, generateTotpSecret, otpauthQrDataUrl, verifyTotpCode } from './totp';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export interface PublicUser {
  id: string;
  email: string;
  username: string;
  role: string;
}

export interface TotpSetup {
  otpauthUrl: string;
  secret: string;
  qrDataUrl: string;
}

@Injectable()
export class AuthService {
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
    if (existing) throw new ConflictException('Email or username already in use');

    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const user = await this.prisma.user.create({
      data: { email: dto.email, username: dto.username, passwordHash },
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
    if (!user || !ok) throw new UnauthorizedException('Invalid credentials');

    // Second factor. When 2FA is on we never issue tokens on the password alone.
    // A missing and an invalid code return the same body so neither is distinguishable.
    if (user.totpEnabled) {
      const valid = dto.code ? this.checkUserTotp(user.totpSecret, dto.code) : false;
      if (!valid) {
        throw new UnauthorizedException({ totpRequired: true, message: 'Code requis' });
      }
    }
    return this.toPublic(user);
  }

  async issueTokens(userId: string, userAgent?: string): Promise<TokenPair> {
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
      },
    });
    return { accessToken, refreshToken, refreshExpiresAt };
  }

  async listSessions(userId: string, currentToken?: string) {
    const currentHash = currentToken ? hashToken(currentToken) : null;
    const rows = await this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, userAgent: true, createdAt: true, expiresAt: true, tokenHash: true },
    });
    return rows.map((r) => ({
      id: r.id,
      userAgent: r.userAgent,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      current: currentHash !== null && r.tokenHash === currentHash,
    }));
  }

  async revokeSession(userId: string, id: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { id, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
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
      throw new UnauthorizedException('Invalid refresh token');
    }
    await this.prisma.refreshToken.update({
      where: { id: record.id },
      data: { revokedAt: new Date() },
    });
    return this.issueTokens(record.userId, record.userAgent ?? undefined);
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

  /** Verify the code against the pending secret and, on success, turn 2FA on. */
  async enableTotp(userId: string, code: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.totpEnabled) throw new BadRequestException('2FA deja active');
    if (!user.totpSecret) throw new BadRequestException('Aucune configuration 2FA en attente');
    if (!this.checkUserTotp(user.totpSecret, code)) {
      throw new BadRequestException('Code invalide');
    }
    await this.prisma.user.update({ where: { id: userId }, data: { totpEnabled: true } });
  }

  /** Verify the code, then clear the secret and turn 2FA off. */
  async disableTotp(userId: string, code: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.totpEnabled) throw new BadRequestException("2FA n'est pas active");
    if (!this.checkUserTotp(user.totpSecret, code)) {
      throw new BadRequestException('Code invalide');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { totpSecret: null, totpEnabled: false },
    });
  }

  async totpStatus(userId: string): Promise<{ enabled: boolean }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    return { enabled: user.totpEnabled };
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
    dto: { email?: string; username?: string },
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
      if (clash) throw new ConflictException('Email or username already in use');
    }
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { email: dto.email, username: dto.username },
    });
    return this.toPublic(user);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const ok = await argon2.verify(user.passwordHash, currentPassword).catch(() => false);
    if (!ok) throw new UnauthorizedException('Mot de passe actuel incorrect');
    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash } });
    // Revoke every other session so a compromised password can't linger.
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private toPublic(user: {
    id: string;
    email: string;
    username: string;
    role: string;
  }): PublicUser {
    return { id: user.id, email: user.email, username: user.username, role: user.role };
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// Precomputed argon2id hash of a random string, used to equalize timing for unknown users.
const DUMMY_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHRzb21lc2FsdA$RdescudvJCsgt3ub+b+dWRWJTmaOWTMHu2AjbUesqFo';
