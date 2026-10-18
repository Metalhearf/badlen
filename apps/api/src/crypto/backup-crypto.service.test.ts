import { describe, it, expect, beforeAll } from 'vitest';
import { createCipheriv, randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import { BackupCryptoService, type EncryptedBackup } from './backup-crypto.service';
import { runWithLocale } from '../common/request-locale';

/**
 * What the sealed envelope is able to tell a reader, and what it deliberately is not.
 *
 * Nothing at the tag can tell a wrong passphrase from a damaged file apart, and the
 * sentence the reader gets names both. These cases hold the two halves apart: the tag
 * failure is one single answer whatever caused it, and the refusals that come from
 * somewhere other than the tag each keep their own sentence.
 */
describe('BackupCryptoService.open, what the refusal is able to say', () => {
  const PASSPHRASE = 'moules-frites-a-quai-1867';
  const service = new BackupCryptoService();
  let sealed: EncryptedBackup;

  beforeAll(async () => {
    sealed = await service.seal(
      { exportedAt: '2026-08-02T00:00:00.000Z', scope: 'personal' },
      PASSPHRASE,
    );
  });

  const refusal = (file: EncryptedBackup, passphrase: string | undefined): Promise<string> =>
    runWithLocale('en', async () => {
      try {
        await service.open(file, passphrase);
      } catch (err) {
        return (err as Error).message;
      }
      throw new Error('expected a refusal');
    });

  it('answers the same sentence for a wrong passphrase and for a damaged file', async () => {
    // Three ways to reach a tag that does not verify: the key is wrong, the ciphertext
    // moved, the tag itself moved.
    const flip = (b64: string, at: number): string => {
      const buf = Buffer.from(b64, 'base64');
      buf[at] = buf[at]! ^ 0x01;
      return buf.toString('base64');
    };

    const wrongKey = await refusal(sealed, 'moules-frites-a-quai-1868');
    const movedCiphertext = await refusal(
      { ...sealed, ciphertext: flip(sealed.ciphertext, 0) },
      PASSPHRASE,
    );
    const movedTag = await refusal({ ...sealed, authTag: flip(sealed.authTag, 0) }, PASSPHRASE);

    expect(wrongKey).toMatch(/Wrong passphrase, or a damaged file/);
    // The point of the case: the reader cannot tell the three apart, because the code
    // cannot either, and the sentence names both possibilities instead of picking one.
    expect(movedCiphertext).toBe(wrongKey);
    expect(movedTag).toBe(wrongKey);
  });

  it('keeps a sentence of its own for every refusal that does not come from the tag', async () => {
    const tag = await refusal(sealed, 'moules-frites-a-quai-1868');

    const noPassphrase = await refusal(sealed, undefined);
    const emptyPassphrase = await refusal(sealed, '');
    const otherCipher = await refusal(
      { ...sealed, cipher: 'aes-128-gcm' } as unknown as EncryptedBackup,
      PASSPHRASE,
    );
    const otherKdf = await refusal(
      { ...sealed, kdf: { ...sealed.kdf, name: 'scrypt' } } as unknown as EncryptedBackup,
      PASSPHRASE,
    );
    // A derivation below the floor: a shape no build ever wrote, so it is the envelope
    // that cannot be read rather than a cost this one declines to pay.
    const underfloor = await refusal(
      { ...sealed, kdf: { ...sealed.kdf, memoryCost: 1_024 } },
      PASSPHRASE,
    );

    expect(noPassphrase).toMatch(/its passphrase is needed/);
    expect(emptyPassphrase).toBe(noPassphrase);
    for (const message of [otherCipher, otherKdf, underfloor]) {
      expect(message).toMatch(/encrypted envelope of this file cannot be read/);
    }
    expect(new Set([tag, noPassphrase, otherCipher]).size).toBe(3);
  });

  /**
   * The cost a file may declare, against the cost the only writer of such files writes.
   *
   * `seal()` has always written 64 MiB, 3 passes and 1 thread, and the ceiling used to
   * stand at 16 times the memory and 3 times the passes. A 329-byte body declaring the
   * ceiling spent 3135 ms and 1075 MiB inside this method before being refused, against
   * 150 ms and 114 MiB for a genuine file, on a libuv pool of 4 that every fs, crypto,
   * dns and zlib call in the process shares.
   */
  it('refuses a derivation heavier than an export writes, and refuses it before paying for it', async () => {
    const started = Date.now();
    const greedy = await refusal(
      { ...sealed, kdf: { ...sealed.kdf, memoryCost: sealed.kdf.memoryCost * 16 } },
      PASSPHRASE,
    );
    const refused = Date.now() - started;

    // The sentence names the cost this build accepts: the reader holding such a file has
    // one thing to do with it, which is to open it where it was written.
    expect(greedy).toMatch(/at most 65536 KiB of memory, 3 passes and 1 thread/);

    // And the refusal lands before the derivation, which is the whole point: opening the
    // same file for real pays for one, and that is the figure this is measured against.
    const opened = Date.now();
    await service.open(sealed, PASSPHRASE);
    expect(refused).toBeLessThan(Date.now() - opened);
  });

  it('sends a plaintext that verified but is not JSON to the envelope sentence, not to the tag one', async () => {
    // Hand-built so the tag does verify: the same derivation the file declares, over a
    // payload that is not JSON. Nothing the product writes lands here; it is the one
    // path where the envelope sentence is given after the tag rather than before it.
    const key = await argon2.hash(PASSPHRASE, {
      raw: true,
      salt: Buffer.from(sealed.kdf.salt, 'base64'),
      type: argon2.argon2id,
      hashLength: sealed.kdf.keyLength,
      memoryCost: sealed.kdf.memoryCost,
      timeCost: sealed.kdf.timeCost,
      parallelism: sealed.kdf.parallelism,
    });
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update('pas du JSON', 'utf8'), cipher.final()]);
    const file: EncryptedBackup = {
      ...sealed,
      iv: iv.toString('base64'),
      authTag: cipher.getAuthTag().toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };

    const message = await refusal(file, PASSPHRASE);
    expect(message).toMatch(/encrypted envelope of this file cannot be read/);
    expect(message).not.toMatch(/Wrong passphrase/);
  });
});
