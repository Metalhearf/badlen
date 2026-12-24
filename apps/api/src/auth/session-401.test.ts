import { describe, expect, it } from 'vitest';
import { HttpException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard, SESSION_401 } from './jwt-auth.guard';
import { msg } from '../common/errors';
import { emptyDatabase } from '../common/test-db';

/**
 * A 401 from this guard says "the session", and it has to say so out loud.
 *
 * The browser tells two 401s apart by this marker: a dead access token is renewed in
 * silence and the request sent again, and a wrong password is an answer to show. Drop
 * the marker and the web client stops renewing, so every reader whose fifteen-minute
 * token expires is thrown back to the sign-in screen mid-sentence. See the matching
 * constant in apps/web/src/lib/api.ts.
 */

/** A guard whose one session row is live, since what is under test here is the 401. */
async function guard(verify: () => Promise<{ sub: string; sid?: string }>) {
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'u1', email: 'u1@example.test', username: 'u1', passwordHash: 'x' }]);
  await seed('RefreshToken', [
    {
      id: 's1',
      userId: 'u1',
      tokenHash: 'h',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 86_400_000),
    },
  ]);
  return new JwtAuthGuard(
    { verifyAsync: verify } as unknown as JwtService,
    {
      getAllAndOverride: () => false,
    } as unknown as Reflector,
    db,
  );
}

const contextWith = (cookies: Record<string, string>) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ cookies, headers: {} }) }),
    getHandler: () => undefined,
    getClass: () => undefined,
  }) as unknown as ExecutionContext;

async function refusalOf(
  cookies: Record<string, string>,
  verify: () => Promise<{ sub: string; sid?: string }>,
) {
  try {
    await (await guard(verify)).canActivate(contextWith(cookies));
  } catch (err) {
    return (err as HttpException).getResponse() as { message: string; code?: string };
  }
  throw new Error('the guard let the request through');
}

describe('the guard 401', () => {
  it('marks a missing token as a session failure, in the reader language', async () => {
    const body = await refusalOf({}, () => Promise.reject(new Error('never called')));
    expect(body.code).toBe(SESSION_401);
    expect(body.message).toBe(msg('auth.missingAccessToken'));
  });

  it('marks an expired token the same way', async () => {
    const body = await refusalOf({ access_token: 'stale' }, () =>
      Promise.reject(new Error('jwt expired')),
    );
    expect(body.code).toBe(SESSION_401);
    expect(body.message).toBe(msg('auth.invalidAccessToken'));
  });

  it('lets a valid token through and names the caller', async () => {
    const req = { cookies: { access_token: 'good' }, headers: {} };
    const ctx = {
      switchToHttp: () => ({ getRequest: () => req }),
      getHandler: () => undefined,
      getClass: () => undefined,
    } as unknown as ExecutionContext;

    const live = await guard(() => Promise.resolve({ sub: 'u1', sid: 's1' }));
    await expect(live.canActivate(ctx)).resolves.toBe(true);
    expect((req as typeof req & { user: { id: string } }).user).toEqual({ id: 'u1' });
  });
});
