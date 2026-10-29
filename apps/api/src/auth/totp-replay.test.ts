// @vitest-environment node
// No database and nothing rendered: an in-memory user row stands in, so "the second
// login was refused" is a fact this file asserts rather than describes.
import { describe, it, expect, beforeAll } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { generateSync } from 'otplib';
import { AuthService } from './auth.service';
import { checkTotpCode, generateTotpSecret } from './totp';
import type { PrismaService } from '../prisma/prisma.service';
import type { SecretCryptoService } from '../crypto/secret-crypto.service';

/**
 * The one-time contract of the second factor, on the sign-in path.
 *
 * A TOTP code is meant to work once. A bare verification does not enforce that: it accepts
 * the same six digits for as long as the authenticator shows them, which is up to a minute
 * and a half here once the drift tolerance is counted. So a code seen over a shoulder, left
 * on a screen, or captured by a phishing proxy is a code an attacker can present again while
 * it is still live. The watermark closes that, and this file proves both halves: the second
 * use of a code is refused, and a later, different code is still let through.
 */

const PASSWORD = 'correct horse battery';

let passwordHash: string;
let secret: string;
beforeAll(async () => {
  passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  secret = generateTotpSecret();
});

/** The code the reader's authenticator is showing this instant. */
const liveCode = () => generateSync({ secret });

interface Row {
  id: string;
  email: string;
  username: string;
  passwordHash: string;
  isDemo: boolean;
  totpEnabled: boolean;
  totpSecret: string | null;
  totpLastStep: number | null;
}

/**
 * A user with 2FA on, and a Prisma double whose `update` actually writes the watermark
 * back onto the row. That write is the whole point: a double that dropped `totpLastStep`
 * would let the second login through and the replay would go unseen, which is exactly the
 * defect a mocked answer hides.
 */
function makeAuth() {
  const row: Row = {
    id: 'u1',
    email: 'reader@example.test',
    username: 'reader',
    passwordHash,
    isDemo: false,
    totpEnabled: true,
    totpSecret: JSON.stringify({ ciphertext: 'c', iv: 'i', authTag: 't' }),
    totpLastStep: null,
  };
  const prisma = {
    user: {
      findFirst: () => Promise.resolve(row),
      // The watermark only rises: a step at or below it writes nothing.
      updateMany: ({ data }: { data: { totpLastStep: number } }) => {
        if (row.totpLastStep !== null && row.totpLastStep >= data.totpLastStep) {
          return Promise.resolve({ count: 0 });
        }
        row.totpLastStep = data.totpLastStep;
        return Promise.resolve({ count: 1 });
      },
    },
    // Signing in is the relay's sign of life; this account has none to put back.
    relay: { updateMany: () => Promise.resolve({ count: 0 }) },
  } as unknown as PrismaService;
  // A crypto double that hands back the real secret, so the TOTP check under test is the
  // real one and only the storage is faked.
  const secrets = {
    encrypt: () => ({ ciphertext: 'c', iv: 'i', authTag: 't' }),
    decrypt: () => secret,
  } as unknown as SecretCryptoService;
  const auth = new AuthService(prisma, {} as never, {} as never, secrets, {} as never);
  return { auth, row };
}

describe('POST /auth/login, TOTP replay', () => {
  it('accepts a live authenticator code once', async () => {
    const { auth } = makeAuth();
    const user = await auth.validateUser({
      identifier: 'reader',
      password: PASSWORD,
      code: liveCode(),
    });
    expect(user.id).toBe('u1');
  });

  it('refuses the same code a second time, so a captured code cannot be replayed', async () => {
    const { auth } = makeAuth();
    const code = liveCode();
    await auth.validateUser({ identifier: 'reader', password: PASSWORD, code });
    // Same six digits, still live, presented again: this is the hole, and it must close.
    await expect(
      auth.validateUser({ identifier: 'reader', password: PASSWORD, code }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  // B11: a right code already used is not called wrong.
  it('says the code has just been used, not that it is wrong', async () => {
    const { auth } = makeAuth();
    const code = liveCode();
    await auth.validateUser({ identifier: 'reader', password: PASSWORD, code });
    const spent = await auth
      .validateUser({ identifier: 'reader', password: PASSWORD, code })
      .catch((e: UnauthorizedException) => e.getResponse());
    expect(spent).toMatchObject({ totpRequired: true, codeSpent: true });
    const wrong = await auth
      .validateUser({ identifier: 'reader', password: PASSWORD, code: '000000' })
      .catch((e: UnauthorizedException) => e.getResponse());
    expect(wrong).not.toHaveProperty('codeSpent');
  });

  it('records the step it accepted, so nothing older can pass either', async () => {
    const { auth, row } = makeAuth();
    await auth.validateUser({ identifier: 'reader', password: PASSWORD, code: liveCode() });
    expect(typeof row.totpLastStep).toBe('number');
  });
});

describe('checkTotpCode, the watermark', () => {
  it('accepts a live code and reports the step it belongs to', () => {
    const res = checkTotpCode(secret, liveCode());
    expect(res.valid).toBe(true);
    expect(res.timeStep).toBeGreaterThan(0);
  });

  it('refuses a code at or below the watermark, and lets a newer step through', () => {
    const code = liveCode();
    const { timeStep } = checkTotpCode(secret, code);
    // Watermarked at its own step: the very same code is now spent.
    expect(checkTotpCode(secret, code, timeStep).valid).toBe(false);
    // Watermarked one step lower: a code from a step strictly above still passes, which is
    // what keeps a legitimate next sign-in working.
    expect(checkTotpCode(secret, code, timeStep - 1).valid).toBe(true);
  });
});
