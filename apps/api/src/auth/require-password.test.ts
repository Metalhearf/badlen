// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { HttpException } from '@nestjs/common';
import { cheapHash } from '../common/cheap-hash';
import { AuthService } from './auth.service';
import { emptyDatabase } from '../common/test-db';

// Creating a read-only link asks the password and nothing else: an account with two-factor
// on must not be asked for a code there, and a wrong password must not pass.

const PASSWORD = 'correct horse battery';
let passwordHash: string;
beforeAll(async () => {
  passwordHash = await cheapHash(PASSWORD);
});

async function makeAuth() {
  const { db, seed } = await emptyDatabase();
  await seed('User', [
    {
      id: 'u1',
      email: 'reader@example.test',
      username: 'reader',
      passwordHash,
      isDemo: false,
      totpEnabled: true,
      totpSecret: '{}',
      totpLastStep: null,
      recoveryCodes: [],
      preferences: {},
    },
  ]);
  return new AuthService(db, {} as never, {} as never, {} as never, {} as never);
}

describe('requirePassword', () => {
  it('refuses a wrong password with a 401', async () => {
    const auth = await makeAuth();
    const err = await auth
      .requirePassword('u1', 'wrong horse battery')
      .catch((e: HttpException) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(401);
    expect(JSON.stringify((err as HttpException).getResponse())).toContain(
      'Mot de passe incorrect',
    );
  });

  it('accepts the right password without a second-factor code, on an account that has one', async () => {
    const auth = await makeAuth();
    await expect(auth.requirePassword('u1', PASSWORD)).resolves.toBeUndefined();
  });
});
