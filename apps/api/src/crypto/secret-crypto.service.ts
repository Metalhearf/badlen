import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { AppConfig } from '../config/configuration';

export interface EncryptedSecret {
  ciphertext: string; // base64
  iv: string; // base64
  authTag: string; // base64
}

/**
 * AES-256-GCM encryption for the two things this build keeps encrypted at rest.
 *
 * The TOTP secret on `User.totpSecret`, written by `AuthService.setupTotp` and opened
 * again on every code check, and the value of a `Credential` row, which today is one
 * of `CREDENTIAL_PROVIDERS` (moralis, coingecko, openfigi) or whatever provider name a
 * restored export happens to carry. That is the whole list, and it is worth keeping
 * exact, because it is also the answer to what a leaked `SECRET_ENCRYPTION_KEY`
 * exposes; the 2FA secret is the expensive half of it and used to go unmentioned here.
 *
 * A crypto wallet's chain and address are not on the list. They are written in the
 * clear on `Account.connectorMeta` by `AccountsService.create`, because an address is
 * public by construction, and the sync reads it on every run. There is no per-account
 * credential behind it either: the `Account.connectorId` column that would have pointed
 * at one was dropped on 15 August 2026 for never having been written. Neither is a
 * Claude key on the list: the `claude` provider left with the statement extraction, as
 * credentials.service.ts says above the list it left.
 *
 * The 32-byte master key comes from SECRET_ENCRYPTION_KEY (base64) in the environment.
 */
@Injectable()
export class SecretCryptoService {
  private readonly key: Buffer;

  constructor(config: ConfigService<AppConfig, true>) {
    this.key = Buffer.from(config.getOrThrow<string>('SECRET_ENCRYPTION_KEY'), 'base64');
  }

  encrypt(plaintext: string): EncryptedSecret {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      ciphertext: ciphertext.toString('base64'),
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64'),
    };
  }

  decrypt(secret: EncryptedSecret): string {
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(secret.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(secret.authTag, 'base64'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(secret.ciphertext, 'base64')),
      decipher.final(),
    ]);
    return plaintext.toString('utf8');
  }
}
