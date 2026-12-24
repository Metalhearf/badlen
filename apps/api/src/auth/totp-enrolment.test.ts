// @vitest-environment node
// Nothing rendered: the user row sits in the in-process database, so "the secret was not
// overwritten" is a fact this file asserts rather than describes.
import { describe, it, expect } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { cheapHash } from '../common/cheap-hash';
import { AuthService } from './auth.service';
import { emptyDatabase } from '../common/test-db';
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

async function makeAuth(totpEnabled: boolean, passwordHash = '') {
  const { db, seed } = await emptyDatabase();
  await seed('User', [
    {
      id: 'u1',
      email: 'reader@example.test',
      username: 'reader',
      totpEnabled,
      totpSecret: ENROLLED,
      passwordHash,
    },
  ]);
  const secrets = {
    encrypt: () => ({ ciphertext: 'fresh', iv: 'i', authTag: 't' }),
    decrypt: () => 'KZXW6ZDPNZSXS2LPNRXW4ZI',
  } as unknown as SecretCryptoService;
  const auth = new AuthService(db, {} as never, {} as never, secrets, {} as never);
  const row = () => db.orm.public.User.where({ id: 'u1' }).firstOrThrow();
  return { auth, row };
}

describe('starting an enrolment while a second factor is live', () => {
  it('is refused, and the stored secret is the one the holder enrolled', async () => {
    const { auth, row } = await makeAuth(true);
    await expect(auth.setupTotp('u1')).rejects.toMatchObject({ message: '2FA déjà active' });
    // The half a mocked rejection would hide: the column still opens the holder's
    // authenticator, and the account is still behind a second factor.
    expect(await row()).toMatchObject({ totpSecret: ENROLLED, totpEnabled: true });
  });

  it('says what enabling a second one says, in the same words', async () => {
    const setup = await (await makeAuth(true)).auth.setupTotp('u1').catch((e: Error) => e.message);
    const enable = await (
      await makeAuth(true)
    ).auth
      .enableTotp('u1', '000000', 'whatever')
      .catch((e: Error) => e.message);
    expect(setup).toBe(enable);
  });

  it('still enrols an account that has no second factor yet', async () => {
    const { auth, row } = await makeAuth(false);
    const setup = await auth.setupTotp('u1');
    expect(setup.secret).toMatch(/^[A-Z2-7]+$/);
    const after = await row();
    expect(after.totpSecret).not.toBe(ENROLLED);
    expect(after.totpEnabled).toBe(false);
  });
});

/** A session alone could otherwise put a factor on the account and lock its owner out. */
describe('turning a second factor on', () => {
  it('asks for the password, and leaves the factor off without the right one', async () => {
    const { auth, row } = await makeAuth(false, await cheapHash('the-password'));
    await auth.setupTotp('u1');
    for (const password of ['', 'not-the-password']) {
      await expect(auth.enableTotp('u1', '000000', password)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    }
    expect((await row()).totpEnabled).toBe(false);
  });
});
