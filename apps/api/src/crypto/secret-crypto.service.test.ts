import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { SecretCryptoService } from './secret-crypto.service';

function makeService(): SecretCryptoService {
  const key = randomBytes(32).toString('base64');
  const config = { get: () => key, getOrThrow: () => key } as unknown as ConfigService;
  return new SecretCryptoService(config as never);
}

describe('SecretCryptoService', () => {
  it('round-trips a secret', () => {
    const svc = makeService();
    const enc = svc.encrypt('my-btc-xpub-secret');
    expect(enc.ciphertext).not.toContain('my-btc');
    expect(svc.decrypt(enc)).toBe('my-btc-xpub-secret');
  });

  it('produces a fresh IV each time', () => {
    const svc = makeService();
    const a = svc.encrypt('same');
    const b = svc.encrypt('same');
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('rejects a tampered ciphertext', () => {
    const svc = makeService();
    const enc = svc.encrypt('sensitive');
    const tampered = { ...enc, authTag: Buffer.from('0'.repeat(16)).toString('base64') };
    expect(() => svc.decrypt(tampered)).toThrow();
  });
});
