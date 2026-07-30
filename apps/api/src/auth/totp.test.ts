import { describe, it, expect, afterEach, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { createGuardrails, generateSync } from 'otplib';
import { buildOtpauthUrl, generateTotpSecret, verifyTotpCode } from './totp';

const legacyGuardrails = createGuardrails({ MIN_SECRET_BYTES: 10 });
const generate = (secret: string, epoch?: number) =>
  generateSync({ secret, guardrails: legacyGuardrails, ...(epoch === undefined ? {} : { epoch }) });

/**
 * RFC 4226 / 6238 by hand, so the codes below are checked against the standard
 * rather than against the library that produced them. An authenticator app
 * implements this and nothing else, so agreeing with it is what makes a secret
 * scannable.
 */
function rfcTotp(secretBase32: string, unixSeconds: number): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of secretBase32.toUpperCase().replace(/=+$/, '')) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(unixSeconds / 30)));
  const mac = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const binary =
    ((mac[offset]! & 0x7f) << 24) |
    ((mac[offset + 1]! & 0xff) << 16) |
    ((mac[offset + 2]! & 0xff) << 8) |
    (mac[offset + 3]! & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

afterEach(() => {
  vi.useRealTimers();
});

describe('totp', () => {
  it('accepts a freshly generated code for its secret', () => {
    const secret = generateTotpSecret();
    expect(verifyTotpCode(secret, generate(secret))).toBe(true);
  });

  it('rejects a wrong code', () => {
    const secret = generateTotpSecret();
    const good = generate(secret);
    // Flip the last digit to guarantee a different, invalid code.
    const bad = good.slice(0, 5) + ((Number(good[5]) + 1) % 10);
    expect(verifyTotpCode(secret, bad)).toBe(false);
  });

  it('rejects a code meant for a different secret', () => {
    const secretA = generateTotpSecret();
    const secretB = generateTotpSecret();
    expect(verifyTotpCode(secretA, generate(secretB))).toBe(false);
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

  it('provisions the app on the default algorithm, digits and period', () => {
    const url = buildOtpauthUrl('alice', generateTotpSecret());
    // otplib 13 omits a parameter that equals its default, where 12 spelled all
    // three out. Absent means SHA1 / 6 digits / 30 seconds to every
    // authenticator app, which is exactly what otplib 12 stated, so a QR built
    // either way provisions the same thing. Anything non-default would appear.
    expect(url).not.toContain('algorithm=');
    expect(url).not.toContain('digits=');
    expect(url).not.toContain('period=');
    expect(url).toMatch(/^otpauth:\/\/totp\/Badlen:alice\?secret=[A-Z2-7]{32}&issuer=Badlen$/);
  });

  it('produces the codes RFC 6238 defines, not merely the ones otplib agrees with', () => {
    const secret = generateTotpSecret();
    for (const epoch of [0, 1_234_567_890, 1_785_000_000, 2_000_000_000]) {
      expect(generate(secret, epoch)).toBe(rfcTotp(secret, epoch));
    }
  });

  it('mints secrets of 160 bits', () => {
    // 32 base32 characters, 20 bytes. The 16-character secrets otplib 12 minted
    // were 10 bytes, below the 128 bits RFC 4226 asks for.
    expect(generateTotpSecret()).toHaveLength(32);
  });

  describe('secrets created before the otplib 13 upgrade', () => {
    // Minted by otplib 12's `authenticator.generateSecret()`, with the codes it
    // produced at a fixed instant. This is what an existing user's authenticator
    // app already holds: if these stop verifying, that user loses access to
    // their own account. otplib 13 rejects secrets this short by default, which
    // is why totp.ts relaxes the guardrail.
    const legacy = [
      { secret: 'J5VBA5YQKMQQ2NCW', at: 1_785_000_000, code: '411113' },
      { secret: 'KQCCAHC4FIAFSTC4', at: 1_785_000_000, code: '758763' },
      { secret: 'IRET4635OQNGMAZZ', at: 1_785_000_000, code: '967693' },
    ];

    it('still produce the codes they produced on otplib 12', () => {
      for (const { secret, at, code } of legacy) {
        expect(generate(secret, at)).toBe(code);
        // And that code is the one the RFC calls for.
        expect(rfcTotp(secret, at)).toBe(code);
      }
    });

    it('still verify through the app', () => {
      for (const { secret, at, code } of legacy) {
        vi.useFakeTimers();
        vi.setSystemTime(at * 1000);
        expect(verifyTotpCode(secret, code)).toBe(true);
        vi.useRealTimers();
      }
    });
  });

  describe('clock drift', () => {
    // One 30-second step either side is accepted, two is not: the window otplib
    // 12 gave through `{ window: 1 }`, now expressed as 30 seconds of tolerance.
    const secret = 'J5VBA5YQKMQQ2NCW';
    const now = 1_785_000_000;

    it.each([
      [-2, false],
      [-1, true],
      [0, true],
      [1, true],
      [2, false],
    ])('a code %i steps away from now is accepted: %s', (steps, accepted) => {
      const drifted = generate(secret, now + steps * 30);
      vi.useFakeTimers();
      vi.setSystemTime(now * 1000);
      expect(verifyTotpCode(secret, drifted)).toBe(accepted);
    });
  });
});
