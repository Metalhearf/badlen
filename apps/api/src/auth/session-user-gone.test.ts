import { describe, expect, it } from 'vitest';
import { HttpException, HttpStatus } from '@nestjs/common';
import { AuthService } from './auth.service';
import { SESSION_401 } from './jwt-auth.guard';
import { FakePrisma } from '../common/fake-prisma';
import type { PrismaService } from '../prisma/prisma.service';
import { msg } from '../common/errors';

/**
 * A token this instance signed, naming an account that is no longer there.
 *
 * It happens to whoever restores a backup, points the API at another database or
 * rebuilds their demonstration: the browser still holds two perfectly valid cookies and
 * the row behind them is gone. Left to `findUniqueOrThrow`, that was a raw Prisma error,
 * so the API answered 500, and the web client reads exactly one cause into a failing
 * `/auth/me`, the server is unreachable, and retried against a server in perfect
 * health, for ever. The session is what is over, so the answer is a 401, marked the way
 * the guard marks its own so the client renews once and then goes to the sign-in screen.
 */

const ADA = {
  id: 'ada',
  email: 'ada@badlen.test',
  username: 'ada',
  firstName: null,
  lastName: null,
  role: 'user',
  isDemo: false,
  passwordHash: 'argon2-hash',
  totpEnabled: false,
  totpSecret: null,
  recoveryCodes: [],
  preferences: null,
};

function serviceOver(rows: Record<string, unknown>[]) {
  const prisma = new FakePrisma();
  prisma.seed('user', rows);
  return new AuthService(
    prisma.client() as PrismaService,
    null as never,
    null as never,
    null as never,
    null as never,
  );
}

async function refusalOf(run: Promise<unknown>) {
  try {
    await run;
  } catch (err) {
    const http = err as HttpException;
    return {
      status: http.getStatus?.(),
      body: http.getResponse?.() as { message?: string; code?: string },
    };
  }
  throw new Error('the service answered instead of refusing');
}

describe('a session whose account no longer exists', () => {
  it('refuses /auth/me as a dead session rather than failing as a server', async () => {
    const auth = serviceOver([]);

    const refusal = await refusalOf(auth.me('ada'));

    expect(refusal.status).toBe(HttpStatus.UNAUTHORIZED);
    expect(refusal.body.code).toBe(SESSION_401);
    expect(refusal.body.message).toBe(msg('auth.sessionUserGone'));
  });

  it('answers the same way on every route that reads the token owner', async () => {
    const auth = serviceOver([]);

    for (const run of [
      auth.totpStatus('ada'),
      auth.updatePreferences('ada', { themeMode: 'dark' }),
      auth.accountDeletion('ada'),
      auth.changePassword('ada', 'whatever', 'whatever-else'),
      auth.consumeRecoveryCode('ada', 'abcd-2345'),
    ]) {
      const refusal = await refusalOf(run);
      expect(refusal.status).toBe(HttpStatus.UNAUTHORIZED);
      expect(refusal.body.code).toBe(SESSION_401);
    }
  });

  it('still answers the account that is there', async () => {
    const auth = serviceOver([ADA]);

    await expect(auth.me('ada')).resolves.toMatchObject({ id: 'ada', username: 'ada' });
  });
});
