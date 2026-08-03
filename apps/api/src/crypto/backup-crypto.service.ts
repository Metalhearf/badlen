import { BadRequestException, Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import { msg, msgWith } from '../common/errors';

/**
 * The passphrase-sealed backup: a file that carries the reader's secrets and depends on
 * nothing outside itself to be opened again.
 *
 * This is deliberately not `SecretCryptoService`. That one encrypts columns at rest with
 * `SECRET_ENCRYPTION_KEY`, a key that lives in the environment: perfect for a database
 * that sits next to its `.env`, and exactly wrong for a backup, because regenerating the
 * key turns the file into noise. This project has already lived through that, having
 * broken a TOTP secret that way. A backup whose readability depends on a secret stored
 * somewhere else is a file that looks complete and is not.
 *
 * So the key is derived from a passphrase the reader chooses at export time, and every
 * parameter needed to derive it again travels inside the file.
 */

/** The only cipher this envelope is written with, and the only one it accepts. */
const CIPHER = 'aes-256-gcm';

/**
 * argon2id, and not a plain hash of the passphrase.
 *
 * A passphrase is short and typed by a person, so the derivation is the only thing
 * standing between a stolen file and its content. SHA-256 of the passphrase would be
 * billions of guesses a second on a rented GPU; argon2id is memory-hard, so the same
 * money buys orders of magnitude fewer. It won the Password Hashing Competition, it is
 * what this codebase already hashes passwords with (`auth.service.ts`), so it adds no
 * dependency and no second opinion about what "slow" means here. scrypt and PBKDF2 were
 * the alternatives: scrypt is memory-hard too and would have been defensible, PBKDF2 is
 * not memory-hard at all and was not.
 *
 * 64 MiB and three passes is the cost of one export or one restore, which is a gesture
 * nobody repeats in a loop, and it stays inside what a self-hosted instance on a small
 * machine can afford.
 */
const KDF_NAME = 'argon2id';
const MEMORY_COST = 65_536; // KiB, so 64 MiB
const TIME_COST = 3;
const PARALLELISM = 1;
const KEY_LENGTH = 32; // aes-256
const SALT_BYTES = 16;

/**
 * What a passphrase has to be to be worth deriving from. Ten characters is the same
 * floor the sign-up form puts on a password, for the same reason.
 */
export const BACKUP_PASSPHRASE_MIN = 10;
export const BACKUP_PASSPHRASE_MAX = 400;

/**
 * The derivation parameters a file is allowed to ask for.
 *
 * They are read from the file rather than assumed, so a file written by an older or a
 * newer build still opens. That makes them attacker-controlled input on the restore
 * path: a file claiming 8 GiB of memory would be a way to take the instance down with
 * an upload, so anything outside these bounds is refused before argon2 sees it.
 */
const LIMITS = {
  memoryCost: { min: 8_192, max: 1_048_576 },
  timeCost: { min: 1, max: 10 },
  parallelism: { min: 1, max: 8 },
} as const;

/** How the key was derived, written into the file so it can be derived again. */
export interface BackupKdf {
  name: typeof KDF_NAME;
  /** base64 */
  salt: string;
  memoryCost: number;
  timeCost: number;
  parallelism: number;
  keyLength: number;
}

/**
 * A sealed backup, as it lands on the reader's disk.
 *
 * Three things stay in the clear on purpose: the marker, so a restore knows what it is
 * holding before it asks for anything; the date and the scope, so a reader with four
 * files in a folder can tell them apart without typing a passphrase four times. Neither
 * is a secret, and both are inside the ciphertext as well.
 */
export interface EncryptedBackup {
  badlenEncryptedBackup: 1;
  exportedAt: string;
  scope: string;
  kdf: BackupKdf;
  cipher: typeof CIPHER;
  /** base64 */
  iv: string;
  /** base64 */
  authTag: string;
  /** base64 of the UTF-8 JSON payload */
  ciphertext: string;
}

/** Tells a sealed file from a plain one, on the only key a plain export never carries. */
export function isEncryptedBackup(file: unknown): file is EncryptedBackup {
  return (
    typeof file === 'object' &&
    file !== null &&
    (file as { badlenEncryptedBackup?: unknown }).badlenEncryptedBackup === 1
  );
}

function positiveInt(v: unknown, bounds: { min: number; max: number }): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < bounds.min || v > bounds.max) {
    throw new BadRequestException(msg('backup.unreadableEnvelope'));
  }
  return v;
}

function base64(v: unknown, minBytes: number): Buffer {
  if (typeof v !== 'string') throw new BadRequestException(msg('backup.unreadableEnvelope'));
  const buf = Buffer.from(v, 'base64');
  if (buf.length < minBytes) throw new BadRequestException(msg('backup.unreadableEnvelope'));
  return buf;
}

@Injectable()
export class BackupCryptoService {
  /**
   * Seal a payload under a passphrase.
   *
   * Every derivation gets its own salt, so two exports of the same data under the same
   * passphrase are two different files and neither says anything about the other.
   */
  async seal(
    payload: { exportedAt: string; scope: string },
    passphrase: string,
  ): Promise<EncryptedBackup> {
    const phrase = this.checkPassphrase(passphrase);
    const salt = randomBytes(SALT_BYTES);
    const kdf: BackupKdf = {
      name: KDF_NAME,
      salt: salt.toString('base64'),
      memoryCost: MEMORY_COST,
      timeCost: TIME_COST,
      parallelism: PARALLELISM,
      keyLength: KEY_LENGTH,
    };
    const key = await this.deriveKey(phrase, salt, kdf);
    const iv = randomBytes(12);
    const cipher = createCipheriv(CIPHER, key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(payload), 'utf8'),
      cipher.final(),
    ]);
    return {
      badlenEncryptedBackup: 1,
      exportedAt: payload.exportedAt,
      scope: payload.scope,
      kdf,
      cipher: CIPHER,
      iv: iv.toString('base64'),
      authTag: cipher.getAuthTag().toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };
  }

  /**
   * Open a sealed file, or refuse it in a sentence.
   *
   * GCM is what makes the refusal honest: the tag is verified before a single byte of
   * plaintext is handed back, so a wrong passphrase cannot produce a half-plausible file
   * to restore from. It fails, and nothing was written.
   *
   * What it cannot do is say which of the two it was. A tag that does not verify is one
   * single event whether the passphrase was mistyped or a byte of the file rotted, and
   * there is no second signal to break the tie, so `backup.wrongPassphrase` names both
   * possibilities in one sentence rather than guessing at one of them. The comment on
   * the catch below says the same thing from the other side.
   *
   * The refusals that do not come from the tag are the ones a reader can act on, and
   * they carry their own sentence: `backup.passphraseRequired` when nothing was typed,
   * and `backup.unreadableEnvelope` when the file does not declare a derivation this
   * build can redo, which is also where the bounds `LIMITS` puts on an attacker-supplied
   * `kdf` land, and where a plaintext that verified but is not JSON lands too.
   */
  async open(file: EncryptedBackup, passphrase: string | undefined): Promise<unknown> {
    if (typeof passphrase !== 'string' || passphrase.length === 0) {
      throw new BadRequestException(msg('backup.passphraseRequired'));
    }
    if (file.cipher !== CIPHER) throw new BadRequestException(msg('backup.unreadableEnvelope'));

    const declared = file.kdf;
    if (typeof declared !== 'object' || declared === null || declared.name !== KDF_NAME) {
      throw new BadRequestException(msg('backup.unreadableEnvelope'));
    }
    const salt = base64(declared.salt, 8);
    const kdf: BackupKdf = {
      name: KDF_NAME,
      salt: declared.salt,
      memoryCost: positiveInt(declared.memoryCost, LIMITS.memoryCost),
      timeCost: positiveInt(declared.timeCost, LIMITS.timeCost),
      parallelism: positiveInt(declared.parallelism, LIMITS.parallelism),
      keyLength: KEY_LENGTH,
    };
    if (declared.keyLength !== KEY_LENGTH) {
      throw new BadRequestException(msg('backup.unreadableEnvelope'));
    }
    const iv = base64(file.iv, 12);
    const authTag = base64(file.authTag, 16);
    const ciphertext = base64(file.ciphertext, 1);

    const key = await this.deriveKey(passphrase, salt, kdf);
    let plaintext: Buffer;
    try {
      const decipher = createDecipheriv(CIPHER, key, iv);
      decipher.setAuthTag(authTag);
      plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
      // The tag did not verify. Either the passphrase is wrong or the file was
      // altered, and nothing here can tell those two apart; the message says both
      // rather than guessing, and nothing was written.
      throw new BadRequestException(msg('backup.wrongPassphrase'));
    }
    try {
      return JSON.parse(plaintext.toString('utf8'));
    } catch {
      throw new BadRequestException(msg('backup.unreadableEnvelope'));
    }
  }

  private checkPassphrase(passphrase: string): string {
    if (
      typeof passphrase !== 'string' ||
      passphrase.length < BACKUP_PASSPHRASE_MIN ||
      passphrase.length > BACKUP_PASSPHRASE_MAX
    ) {
      throw new BadRequestException(
        msgWith('backup.passphraseLength', [
          String(BACKUP_PASSPHRASE_MIN),
          String(BACKUP_PASSPHRASE_MAX),
        ]),
      );
    }
    return passphrase;
  }

  private deriveKey(passphrase: string, salt: Buffer, kdf: BackupKdf): Promise<Buffer> {
    return argon2.hash(passphrase, {
      raw: true,
      salt,
      type: argon2.argon2id,
      hashLength: kdf.keyLength,
      memoryCost: kdf.memoryCost,
      timeCost: kdf.timeCost,
      parallelism: kdf.parallelism,
    });
  }
}
