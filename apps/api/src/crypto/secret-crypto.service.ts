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
 * AES-256-GCM encryption for the four things this build keeps encrypted at rest.
 *
 * The TOTP secret on `User.totpSecret`, written by `AuthService.setupTotp` and opened
 * again on every code check; the value of a `Credential` row, which today is one
 * of `CREDENTIAL_PROVIDERS` (moralis alone) or whatever provider name an older build or a
 * restored export happens to carry; and the mail server password inside the one
 * `AppSetting` row `MailService` writes, opened only to hand it to a transport; and the
 * opening code of a relay (`Relay.code`), opened on the night it seals the letter. That is
 * the whole list, and it is worth keeping exact, because it is also the answer to what a
 * leaked `SECRET_ENCRYPTION_KEY` exposes, and the 2FA secret is the expensive half of it.
 *
 * A crypto wallet's chain and address are not on the list. They are written in the
 * clear on `Account.connectorMeta` by `AccountsService.create`, because an address is
 * public by construction, and the sync reads it on every run.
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
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(secret.iv, 'base64'), {
      authTagLength: 16,
    });
    decipher.setAuthTag(Buffer.from(secret.authTag, 'base64'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(secret.ciphertext, 'base64')),
      decipher.final(),
    ]);
    return plaintext.toString('utf8');
  }
}
