// @vitest-environment node
// No database and nothing rendered: an in-memory user row stands in, so "the secret was
// not overwritten" is a fact this file asserts rather than describes.
import { describe, it, expect } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { cheapHash } from '../common/cheap-hash';
import { AuthService } from './auth.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { SecretCryptoService } from '../crypto/secret-crypto.service';

/**
 * Enrolling a second factor on an account that already has one.
 *
 * Turning the factor off is `disableTotp`, which asks for a code. `setupTotp` writes a
 * fresh secret and `totpEnabled: false`, so without a guard of its own it is that same
 * removal, with nothing but a session behind it: the holder's authenticator stops
 * opening the account, and the caller enrols their own in its place. A password reset
 * does not undo that, and no route resets another account's second factor.
 */

const ENROLLED = JSON.stringify({ ciphertext: 'c', iv: 'i', authTag: 't' });

function makeAuth(totpEnabled: boolean) {
  const row = { id: 'u1', username: 'reader', totpEnabled, totpSecret: ENROLLED, passwordHash: '' };
  const prisma = {
    user: {
      findUnique: () => Promise.resolve(row),
      updateMany: ({ where, data }: { where: Partial<typeof row>; data: Partial<typeof row> }) => {
        const hit = Object.entries(where).every(([k, v]) => row[k as keyof typeof row] === v);
        if (hit) Object.assign(row, data);
        return Promise.resolve({ count: hit ? 1 : 0 });
      },
    },
  } as unknown as PrismaService;
  const secrets = {
    encrypt: () => ({ ciphertext: 'fresh', iv: 'i', authTag: 't' }),
    decrypt: () => 'KZXW6ZDPNZSXS2LPNRXW4ZI',
  } as unknown as SecretCryptoService;
  const auth = new AuthService(prisma, {} as never, {} as never, secrets, {} as never);
  return { auth, row };
}

describe('starting an enrolment while a second factor is live', () => {
  it('is refused, and the stored secret is the one the holder enrolled', async () => {
    const { auth, row } = makeAuth(true);
    await expect(auth.setupTotp('u1')).rejects.toMatchObject({ message: '2FA déjà active' });
    // The half a mocked rejection would hide: the column still opens the holder's
    // authenticator, and the account is still behind a second factor.
    expect(row.totpSecret).toBe(ENROLLED);
    expect(row.totpEnabled).toBe(true);
  });

  it('says what enabling a second one says, in the same words', async () => {
    const setup = await makeAuth(true)
      .auth.setupTotp('u1')
      .catch((e: Error) => e.message);
    const enable = await makeAuth(true)
      .auth.enableTotp('u1', '000000', 'whatever')
      .catch((e: Error) => e.message);
    expect(setup).toBe(enable);
  });

  it('still enrols an account that has no second factor yet', async () => {
    const { auth, row } = makeAuth(false);
    const setup = await auth.setupTotp('u1');
    expect(setup.secret).toMatch(/^[A-Z2-7]+$/);
    expect(row.totpSecret).not.toBe(ENROLLED);
    expect(row.totpEnabled).toBe(false);
  });
});

/** A session alone could otherwise put a factor on the account and lock its owner out. */
describe('turning a second factor on', () => {
  it('asks for the password, and leaves the factor off without the right one', async () => {
    const { auth, row } = makeAuth(false);
    row.passwordHash = await cheapHash('the-password');
    await auth.setupTotp('u1');
    for (const password of ['', 'not-the-password']) {
      await expect(auth.enableTotp('u1', '000000', password)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    }
    expect(row.totpEnabled).toBe(false);
  });
});
