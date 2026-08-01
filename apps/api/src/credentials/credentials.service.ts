import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { toJson } from '../common/json';
import { msg, msgWith } from '../common/errors';

// Providers whose secrets the app knows how to use.
/** @contract The providers this service accepts; the union type below is derived from it. */
// `claude` was here for the statement extraction, which had no caller and went with the
// import surface. A provider nobody reads is an invitation to paste a key for nothing, so
// it left too; it comes back with the extraction if imports ever ship.
export const CREDENTIAL_PROVIDERS = ['moralis', 'coingecko', 'openfigi'] as const;
type CredentialProvider = (typeof CREDENTIAL_PROVIDERS)[number];

export interface CredentialInfo {
  provider: string;
  label: string | null;
  hint: string | null;
  configured: boolean;
  updatedAt: Date;
}

@Injectable()
export class CredentialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly secrets: SecretCryptoService,
  ) {}

  async list(userId: string): Promise<CredentialInfo[]> {
    const creds = await this.prisma.credential.findMany({ where: { userId } });
    return creds.map((c) => ({
      provider: c.provider,
      label: c.label,
      hint: (c.meta as { hint?: string } | null)?.hint ?? null,
      configured: true,
      updatedAt: c.updatedAt,
    }));
  }

  async set(userId: string, provider: string, value: string, label?: string): Promise<void> {
    if (!CREDENTIAL_PROVIDERS.includes(provider as CredentialProvider)) {
      throw new BadRequestException(msgWith('credential.unknownProvider', provider));
    }
    const trimmed = value.trim();
    if (!trimmed) throw new BadRequestException(msg('credential.emptyValue'));

    const enc = this.secrets.encrypt(trimmed);
    const meta = toJson({ hint: trimmed.slice(-4) });
    const existing = await this.prisma.credential.findFirst({ where: { userId, provider } });

    if (existing) {
      await this.prisma.credential.update({
        where: { id: existing.id },
        data: { ciphertext: enc.ciphertext, iv: enc.iv, authTag: enc.authTag, label, meta },
      });
    } else {
      await this.prisma.credential.create({
        data: {
          userId,
          provider,
          label,
          ciphertext: enc.ciphertext,
          iv: enc.iv,
          authTag: enc.authTag,
          meta,
        },
      });
    }
  }

  async remove(userId: string, provider: string): Promise<void> {
    const res = await this.prisma.credential.deleteMany({ where: { userId, provider } });
    if (res.count === 0) throw new NotFoundException(msg('credential.notFound'));
  }

  /** Decrypt a stored secret for internal use; null if not configured. */
  async get(userId: string, provider: string): Promise<string | null> {
    const cred = await this.prisma.credential.findFirst({ where: { userId, provider } });
    if (!cred) return null;
    return this.secrets.decrypt({
      ciphertext: cred.ciphertext,
      iv: cred.iv,
      authTag: cred.authTag,
    });
  }
}
