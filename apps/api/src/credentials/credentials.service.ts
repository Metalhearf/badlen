import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createPrivateKey } from 'node:crypto';
import { DB, type Db } from '../prisma/db';
import {
  SecretCryptoService,
  secretContext,
  type EncryptedSecret,
} from '../crypto/secret-crypto.service';
import { toJson } from '../common/json';
import { msg, msgWith, type MessageKey } from '../common/errors';
import { bankSessionsOf, closeBankSessions } from '../bank-sync/close-sessions';

// The one provider the settings screen offers a key field for, and the whole of what
// `set` accepts: any other name comes back a 400 that quotes it. The union type below is
// derived from this list, so the two cannot drift apart.
//
// A provider nobody reads is an invitation to paste a key for nothing, so it does not
// belong on this list. `moralis` is on it because `AccountsService.userKey` opens that row
// on a wallet sync, and `enablebanking` (a PEM, its label the application id) because
// `BankSyncService` opens it on a bank read. `coingecko` and `openfigi` were on it and were opened by nobody: the
// keys those two APIs receive come from COINGECKO_DEMO_KEY and OPENFIGI_API_KEY in the
// environment, and no method of either service takes a per-user key. An operator who has
// one still sets those variables; a reader is no longer asked for a key that goes nowhere.
//
// `list` and `remove` take any name on purpose, so a row an older build stored, or a
// restore carried in, is still shown and can still be deleted.
export const CREDENTIAL_PROVIDERS = ['moralis', 'enablebanking'] as const;
type CredentialProvider = (typeof CREDENTIAL_PROVIDERS)[number];
type StoredCredential = EncryptedSecret & { userId: string; provider: string };

export interface CredentialInfo {
  provider: string;
  label: string | null;
  hint: string | null;
  configured: boolean;
  /**
   * Whether the stored row still opens under the SECRET_ENCRYPTION_KEY this instance
   * runs on. False means the row is there and its plaintext is gone for good.
   */
  readable: boolean;
  updatedAt: Date;
}

@Injectable()
export class CredentialsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly secrets: SecretCryptoService,
  ) {}

  /**
   * The stored rows, each one opened to see whether it still opens.
   *
   * The hint is the last four characters of the key, written in the clear beside the
   * ciphertext, so a row restored into an instance running on another
   * SECRET_ENCRYPTION_KEY still prints a plausible `configured ••••3456` while its
   * plaintext is unreachable. That is the one thing this screen must not say, so the
   * row is decrypted here rather than assumed readable: a handful of rows of some
   * thirty bytes is a cost worth paying to never claim a key the instance cannot use.
   */
  async list(userId: string): Promise<CredentialInfo[]> {
    const creds = await this.db.orm.public.Credential.where({ userId }).all();
    return creds.map((c) => ({
      provider: c.provider,
      label: c.label,
      // Any characters of a private key are a fragment of it, and mean nothing to a reader.
      hint:
        c.provider === 'enablebanking'
          ? null
          : ((c.meta as { hint?: string } | null)?.hint ?? null),
      configured: true,
      readable: this.opens(c),
      updatedAt: c.updatedAt,
    }));
  }

  private opens(cred: StoredCredential): boolean {
    try {
      this.secrets.decrypt(cred, secretContext.credential(cred.userId, cred.provider));
      return true;
    } catch {
      return false;
    }
  }

  async set(userId: string, provider: string, value: string, label?: string): Promise<void> {
    if (!CREDENTIAL_PROVIDERS.includes(provider as CredentialProvider)) {
      throw new BadRequestException(msgWith('credential.unknownProvider', provider));
    }
    const trimmed = value.trim();
    if (!trimmed) throw new BadRequestException(msg('credential.emptyValue'));
    const refusal = provider === 'enablebanking' ? bankKeyRefusal(label, trimmed) : null;
    if (refusal) throw new BadRequestException(msg(refusal));

    const enc = this.secrets.encrypt(trimmed, secretContext.credential(userId, provider));
    const meta = toJson(provider === 'enablebanking' ? {} : { hint: trimmed.slice(-4) });
    const existing = await this.db.orm.public.Credential.where({ userId, provider }).first();
    // A session belongs to the key that opened it: closed with it, before it is gone.
    if (
      existing &&
      provider === 'enablebanking' &&
      isAnotherBankKey(this.secrets, existing, label, trimmed)
    ) {
      const accounts = await this.db.orm.public.Account.where({ userId }).all();
      await closeBankSessions(this.db, this.secrets, userId, bankSessionsOf(accounts));
    }

    const named = label !== undefined ? { label } : {};
    if (existing) {
      const replaced = await this.db.orm.public.Credential.where({ id: existing.id }).updateFirst({
        ...enc,
        ...named,
        meta,
      });
      // Removed by another request since it was read.
      if (!replaced) throw new NotFoundException(msg('credential.notFound'));
    } else {
      await this.db.orm.public.Credential.create({
        userId,
        provider,
        ...named,
        ...enc,
        meta,
      });
    }
  }

  async remove(userId: string, provider: string): Promise<void> {
    const { held } = await this.db.orm.public.Credential.where({ userId, provider }).aggregate(
      (a) => ({ held: a.count() }),
    );
    if (!held) {
      throw new NotFoundException(msg('credential.notFound'));
    }
    // Once the key is gone nothing can close a consent it opened, so it goes first.
    if (provider === 'enablebanking') {
      const accounts = await this.db.orm.public.Account.where({ userId }).all();
      await closeBankSessions(this.db, this.secrets, userId, bankSessionsOf(accounts));
    }
    const removed = await this.db.orm.public.Credential.where({
      userId,
      provider,
    }).deleteAndCount();
    if (removed === 0) throw new NotFoundException(msg('credential.notFound'));
  }

  /** Decrypt a stored secret for internal use; null if not configured. */
  async get(userId: string, provider: string): Promise<string | null> {
    const cred = await this.db.orm.public.Credential.where({ userId, provider }).first();
    if (!cred) return null;
    return this.secrets.decrypt(cred, secretContext.credential(userId, provider));
  }
}

/** Whether a bank key replaces the stored one by another, which ends every consent it opened. */
export function isAnotherBankKey(
  secrets: SecretCryptoService,
  stored: StoredCredential & { label: string | null },
  label: string | null | undefined,
  pem: string,
): boolean {
  if (stored.label !== (label ?? null)) return true;
  try {
    const context = secretContext.credential(stored.userId, stored.provider);
    return secrets.decrypt(stored, context).trim() !== pem.trim();
  } catch {
    return true;
  }
}

// The application id signs every call as the JWT's `kid`, and the key has to open.
export function bankKeyRefusal(label: string | null | undefined, pem: string): MessageKey | null {
  if (!/^[\w-]{8,80}$/.test(label ?? '')) return 'credential.appIdFormat';
  try {
    createPrivateKey(pem);
    return null;
  } catch {
    return 'credential.notPrivateKey';
  }
}
