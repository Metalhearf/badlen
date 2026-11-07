import { BadRequestException, Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import { msg, msgWith } from '../common/errors';

/**
 * The passphrase-sealed backup: a file that carries the reader's secrets and depends on
 * nothing outside itself to be opened again.
 *
 * Deliberately not `SecretCryptoService`, which encrypts columns at rest with
 * `SECRET_ENCRYPTION_KEY`: a key that lives in the environment is right for a database
 * sitting next to its `.env` and wrong for a backup, because regenerating it turns the
 * file into noise. A backup whose readability depends on a secret stored somewhere else
 * is a file that looks complete and is not.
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
 * standing between a stolen file and its content: a plain hash is billions of guesses a
 * second on a rented GPU, and argon2id is memory-hard. It is also what this codebase
 * hashes passwords with, so it adds no dependency and no second opinion about what "slow"
 * means here. scrypt would have been defensible; PBKDF2, not being memory-hard, was not.
 *
 * The cost below is the cost of one export or one restore, a gesture nobody repeats in a
 * loop, and stays inside what a self-hosted instance on a small machine can afford.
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
 * They are read from the file rather than assumed, so a file written with a lighter
 * derivation than today's still opens. That makes them attacker-controlled input on the
 * restore path: a file claiming 8 GiB of memory would be a way to take the instance down
 * with an upload, so anything outside these bounds is refused before argon2 sees it.
 *
 * The ceiling is what `seal()` writes, because `seal()` is the only thing that ever
 * writes one of these files, and the three constants above are its whole history: no
 * genuine backup has ever declared anything heavier. Set at 16 times the memory and 3
 * times the passes, the bound let a 329-byte body cost 3135 ms and 1075 MiB before its
 * refusal, against 150 ms and 114 MiB for a real file, on the libuv pool of 4 that every
 * fs, crypto, dns and zlib call in the process shares. Raising the cost of an export
 * raises this with it, in the same edit.
 */
const LIMITS = {
  memoryCost: { min: 8_192, max: MEMORY_COST },
  timeCost: { min: 1, max: TIME_COST },
  parallelism: { min: 1, max: PARALLELISM },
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
  if (typeof v !== 'number' || !Number.isInteger(v) || v < bounds.min) {
    throw new BadRequestException(msg('backup.unreadableEnvelope'));
  }
  // Said apart from the envelope being unreadable, because this one is readable and the
  // reader can act on it: the file asks for more than this build spends on an export, so
  // it is the build that wrote it which opens it.
  if (v > bounds.max) {
    throw new BadRequestException(
      msgWith('backup.derivationTooCostly', [
        String(MEMORY_COST),
        String(TIME_COST),
        String(PARALLELISM),
      ]),
    );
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
   * GCM makes the refusal honest: the tag is verified before a byte of plaintext is handed
   * back, so a wrong passphrase cannot produce a half-plausible file to restore from.
   *
   * What it cannot do is say which of the two it was: a tag that does not verify is one
   * event whether the passphrase was mistyped or a byte of the file rotted, so
   * `backup.wrongPassphrase` names both rather than guessing at one.
   *
   * The refusals that do not come from the tag carry their own sentence:
   * `backup.passphraseRequired` when nothing was typed, and `backup.unreadableEnvelope`
   * when the file declares no derivation this build can redo, which is where the bounds
   * `LIMITS` puts on an attacker-supplied `kdf` land, and a plaintext that verified and
   * is not JSON with them.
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
      const decipher = createDecipheriv(CIPHER, key, iv, { authTagLength: 16 });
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
