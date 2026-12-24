// @vitest-environment node
// Nothing rendered: the user row sits in the in-process database, so "the second login
// was refused" is a fact this file asserts rather than describes.
import { describe, it, expect, beforeAll } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { cheapHash } from '../common/cheap-hash';
import { generateSync } from 'otplib';
import { AuthService } from './auth.service';
import { checkTotpCode, generateTotpSecret } from './totp';
import { emptyDatabase } from '../common/test-db';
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
  passwordHash = await cheapHash(PASSWORD);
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
 * A user with 2FA on, in the database, so the watermark a sign-in writes is the one the
 * next sign-in reads. That write is the whole point: a double that dropped `totpLastStep`
 * would let the second login through and the replay would go unseen, which is exactly the
 * defect a mocked answer hides.
 */
async function makeAuth() {
  const { db, seed } = await emptyDatabase();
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
  await seed('User', [{ ...row }]);
  // A crypto double that hands back the real secret, so the TOTP check under test is the
  // real one and only the storage is faked.
  const secrets = {
    encrypt: () => ({ ciphertext: 'c', iv: 'i', authTag: 't' }),
    decrypt: () => secret,
  } as unknown as SecretCryptoService;
  const auth = new AuthService(db, {} as never, {} as never, secrets, {} as never);
  const stored = () => db.orm.public.User.where({ id: 'u1' }).firstOrThrow();
  return { auth, stored };
}

describe('POST /auth/login, TOTP replay', () => {
  it('accepts a live authenticator code once', async () => {
    const { auth } = await makeAuth();
    const user = await auth.validateUser({
      identifier: 'reader',
      password: PASSWORD,
      code: liveCode(),
    });
    expect(user.id).toBe('u1');
  });

  it('refuses the same code a second time, so a captured code cannot be replayed', async () => {
    const { auth } = await makeAuth();
    const code = liveCode();
    await auth.validateUser({ identifier: 'reader', password: PASSWORD, code });
    // Same six digits, still live, presented again: this is the hole, and it must close.
    await expect(
      auth.validateUser({ identifier: 'reader', password: PASSWORD, code }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  // B11: a right code already used is not called wrong.
  it('says the code has just been used, not that it is wrong', async () => {
    const { auth } = await makeAuth();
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
    const { auth, stored } = await makeAuth();
    await auth.validateUser({ identifier: 'reader', password: PASSWORD, code: liveCode() });
    expect(typeof (await stored()).totpLastStep).toBe('number');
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
