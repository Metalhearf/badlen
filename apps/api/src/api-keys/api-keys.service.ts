import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { API_KEY_SCOPES, isApiKeyScope, type ApiKeyScope } from '@badlen/shared';
import { textList } from '../prisma/columns';
import { DB, type Db, type Queryable } from '../prisma/db';
import type { CreateApiKeyDto } from './dto';
import { msg, msgWith } from '../common/errors';
import { passwordStillHeld, underCredentialLock } from '../auth/credential-lock';

/** Metadata returned to the UI. Never carries the raw key. */
export interface ApiKeyInfo {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

/** Returned once, at creation only: the metadata plus the raw key in cleartext. */
export interface CreatedApiKey extends ApiKeyInfo {
  key: string;
}

/** A verified key, resolved by the guard from a bearer token. */
export interface VerifiedApiKey {
  id: string;
  userId: string;
  scopes: ApiKeyScope[];
}

/** Every key of the reader at once, for the remedies that end a stolen session. */
export async function revokeEveryKey(db: Queryable, userId: string): Promise<void> {
  await db.orm.public.ApiKey.where({ userId, revokedAt: null }).updateAndCount({
    revokedAt: new Date(),
  });
}

@Injectable()
export class ApiKeysService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(userId: string): Promise<ApiKeyInfo[]> {
    const rows = await this.db.orm.public.ApiKey.where({ userId, revokedAt: null })
      .orderBy((k) => k.createdAt.desc())
      .all();
    return rows.map((r) => this.toInfo(r));
  }

  async create(
    userId: string,
    dto: Pick<CreateApiKeyDto, 'name' | 'scopes' | 'expiresAt'>,
    provedPasswordHash: string,
  ): Promise<CreatedApiKey> {
    const scopes = [...new Set(dto.scopes)];
    if (scopes.length === 0) throw new BadRequestException(msg('apiKey.scopeRequired'));
    for (const s of scopes) {
      if (!isApiKeyScope(s)) throw new BadRequestException(msgWith('apiKey.unknownScope', s));
    }

    let expiresAt: Date | null = null;
    if (dto.expiresAt) {
      const d = new Date(dto.expiresAt);
      if (Number.isNaN(d.getTime())) throw new BadRequestException(msg('apiKey.invalidExpiry'));
      if (d.getTime() <= Date.now()) {
        throw new BadRequestException(msg('apiKey.expiryInPast'));
      }
      expiresAt = d;
    }

    // Opaque 32-byte random key, prefixed so it is recognisable. Shown once.
    const key = `sk_${randomBytes(32).toString('hex')}`;
    const prefix = key.slice(0, 11); // "sk_" + 8 hex chars

    // The password was proved before this insert: a change or reset since sweeps the keys that
    // exist, so a key written after it needs the proof to still hold.
    const row = await underCredentialLock(this.db, userId, async (tx) => {
      if (!(await passwordStillHeld(tx, userId, provedPasswordHash))) {
        throw new UnauthorizedException(msg('auth.wrongPassword'));
      }
      return tx.orm.public.ApiKey.create({
        userId,
        name: dto.name.trim(),
        keyHash: hashKey(key),
        prefix,
        scopes,
        expiresAt,
      });
    });

    return { ...this.toInfo(row), key };
  }

  async revoke(userId: string, id: string): Promise<void> {
    const revoked = await this.db.orm.public.ApiKey.where({
      id,
      userId,
      revokedAt: null,
    }).updateAndCount({ revokedAt: new Date() });
    if (revoked === 0) throw new NotFoundException(msg('apiKey.notFound'));
  }

  /**
   * Resolve a raw bearer key to a valid, active API key and bump lastUsedAt.
   * Returns null when the key is unknown, revoked or expired.
   */
  async verify(rawKey: string): Promise<VerifiedApiKey | null> {
    const key = rawKey.trim();
    if (!key.startsWith('sk_')) return null;

    const row = await this.db.orm.public.ApiKey.where({ keyHash: hashKey(key) }).first();
    if (!row) return null;
    if (row.revokedAt) return null;
    if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return null;

    // Audit trail: last time this key was used. Fire-and-forget so a write hiccup
    // never blocks a read request.
    void this.db.orm.public.ApiKey.where({ id: row.id })
      .updateAndCount({ lastUsedAt: new Date() })
      .catch(() => undefined);

    const scopes = textList(row.scopes).filter(isApiKeyScope);
    return { id: row.id, userId: row.userId, scopes };
  }

  private toInfo(row: {
    id: string;
    name: string;
    prefix: string;
    scopes: readonly (string | null)[] | null;
    expiresAt: Date | null;
    lastUsedAt: Date | null;
    createdAt: Date;
  }): ApiKeyInfo {
    return {
      id: row.id,
      name: row.name,
      prefix: row.prefix,
      // Only surface recognised scopes; keeps the UI in sync with the current set.
      scopes: textList(row.scopes).filter((s) => (API_KEY_SCOPES as readonly string[]).includes(s)),
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}

/** SHA-256 hex of the opaque key, mirroring the RefreshToken hashing approach. */
function hashKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}
