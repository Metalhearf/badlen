import { describe, it, expect } from 'vitest';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { ReadOnlyGuard } from './read-only.guard';
import { msg } from '../common/errors';

/**
 * What the demonstration account may do, route by route.
 *
 * The guard used to let through every path holding `/auth/`, which was written so a
 * visitor could sign out and in fact opened the whole account: the name, the password
 * (asked for the current one, and the sign-in screen prints `demo` / `demo`), the
 * sessions of the other visitors, the second factor, the preferences. Any of those is
 * enough to lock a public demonstration for everyone, permanently.
 *
 * So this file names each of them and expects a refusal, and it names the routes that
 * must keep working beside them, because a guard that also blocks signing out or a real
 * reader's own settings is not a fix. The last case is the one that keeps the direction
 * of the default: a route nobody has thought of yet, under `/auth/`, is refused.
 */

/** A demo visitor, a real reader, and nobody. */
const DEMO = 'demo-user';
const READER = 'real-user';

const prisma = {
  user: {
    findUnique: ({ where }: { where: { id: string } }) =>
      Promise.resolve({ isDemo: where.id === DEMO }),
  },
};

/** The request as Express hands it over: the global `api` prefix is on the path. */
function context(method: string, path: string, userId?: string): ExecutionContext {
  const req = { method, path: `/api${path}`, ...(userId ? { user: { id: userId } } : {}) };
  return { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
}

function guard(): ReadOnlyGuard {
  return new ReadOnlyGuard(prisma as never);
}

/** Every mutation the demonstration used to be able to perform on its own account. */
const CLOSED: [string, string, string][] = [
  ['renaming the shared account, for every visitor after them', 'PATCH', '/auth/me'],
  ['changing its preferences, which outlive the visit', 'PATCH', '/auth/me/preferences'],
  ['changing its password, which is public, and locking everyone out', 'POST', '/auth/password'],
  ['signing the other visitors out', 'POST', '/auth/sessions/revoke-others'],
  ['revoking one session by id', 'DELETE', '/auth/sessions/sess-1'],
  ['starting a second factor on it', 'POST', '/auth/2fa/setup'],
  ['turning that second factor on, which locks it too', 'POST', '/auth/2fa/enable'],
  ['turning it off again', 'POST', '/auth/2fa/disable'],
  ['rolling the recovery codes', 'POST', '/auth/2fa/recovery-codes'],
  ['deleting the account itself', 'DELETE', '/auth/me'],
];

describe('the demonstration account, on its own auth routes', () => {
  for (const [what, method, path] of CLOSED) {
    it(`refuses ${what} (${method} ${path})`, async () => {
      await expect(guard().canActivate(context(method, path, DEMO))).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it(`still lets a real reader do it (${method} ${path})`, async () => {
      await expect(guard().canActivate(context(method, path, READER))).resolves.toBe(true);
    });
  }

  it('refuses a route added under /auth/ that nobody has allowed', async () => {
    // The point of the allow list: the default for anything new is a refusal.
    await expect(
      guard().canActivate(context('POST', '/auth/quelque-chose-de-nouveau', DEMO)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses everything else it refused before', async () => {
    await expect(guard().canActivate(context('POST', '/accounts', DEMO))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('explains itself, in both languages', async () => {
    // A visitor who tried to rename the account reads a sentence, not a guard's name.
    const refusal = await guard()
      .canActivate(context('PATCH', '/auth/me', DEMO))
      .then(() => null)
      .catch((e: unknown) => e as ForbiddenException);
    expect(refusal?.message).toBe(msg('auth.demoReadOnly'));
    expect(msg('auth.demoReadOnly', 'fr')).toContain('lecture seule');
    expect(msg('auth.demoReadOnly', 'en')).toContain('read-only');
  });
});

describe('what the demonstration keeps', () => {
  it('signs out', async () => {
    await expect(guard().canActivate(context('POST', '/auth/logout', DEMO))).resolves.toBe(true);
  });

  it('signs out through a trailing slash too, since Express routes that there', async () => {
    await expect(guard().canActivate(context('POST', '/auth/logout/', DEMO))).resolves.toBe(true);
  });

  it.each([
    ['GET', '/auth/me'],
    ['GET', '/auth/config'],
    ['GET', '/auth/sessions'],
    ['GET', '/auth/2fa/status'],
    ['GET', '/accounts'],
  ])('reads: %s %s', async (method, path) => {
    await expect(guard().canActivate(context(method, path, DEMO))).resolves.toBe(true);
  });

  it.each([
    ['POST', '/auth/demo'],
    ['POST', '/auth/refresh'],
    ['POST', '/auth/login'],
  ])('signs in and renews: %s %s', async (method, path) => {
    // Public routes: no session, so no account to judge.
    await expect(guard().canActivate(context(method, path))).resolves.toBe(true);
  });
});
