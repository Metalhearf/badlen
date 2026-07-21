import { describe, it, expect } from 'vitest';
import { authenticator } from 'otplib';
import { buildOtpauthUrl, generateTotpSecret, verifyTotpCode } from './totp';

describe('totp', () => {
  it('accepts a freshly generated code for its secret', () => {
    const secret = generateTotpSecret();
    const code = authenticator.generate(secret);
    expect(verifyTotpCode(secret, code)).toBe(true);
  });

  it('rejects a wrong code', () => {
    const secret = generateTotpSecret();
    const good = authenticator.generate(secret);
    // Flip the last digit to guarantee a different, invalid code.
    const bad = good.slice(0, 5) + ((Number(good[5]) + 1) % 10);
    expect(verifyTotpCode(secret, bad)).toBe(false);
  });

  it('rejects a code meant for a different secret', () => {
    const secretA = generateTotpSecret();
    const secretB = generateTotpSecret();
    const codeForB = authenticator.generate(secretB);
    expect(verifyTotpCode(secretA, codeForB)).toBe(false);
  });

  it('never throws on garbage input', () => {
    expect(verifyTotpCode('not-a-secret', 'nope')).toBe(false);
  });

  it('builds an otpauth URL with the Badlen issuer and username label', () => {
    const url = buildOtpauthUrl('alice', generateTotpSecret());
    expect(url).toMatch(/^otpauth:\/\/totp\//);
    expect(url).toContain('issuer=Badlen');
    expect(url).toContain('alice');
  });
});
