import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Logger, GoneException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';

/**
 * In-memory Prisma double covering just the `user` and `refreshToken` methods the
 * password-reset paths touch, so we can exercise request -> reset end to end
 * (the real token only ever leaves the service through the logged link).
 */
interface User {
  id: string;
  email: string;
  username: string;
  isDemo: boolean;
  passwordHash: string;
  resetTokenHash: string | null;
  resetTokenExpiresAt: Date | null;
}
interface Refresh {
  id: string;
  userId: string;
  revokedAt: Date | null;
}

function makeService(users: User[], refresh: Refresh[] = []) {
  const prisma = {
    user: {
      findFirst: ({ where }: { where: Record<string, unknown> }) => {
        if (Array.isArray(where.OR)) {
          const or = where.OR as { email?: string; username?: string }[];
          const email = or.find((o) => o.email)?.email;
          const username = or.find((o) => o.username)?.username;
          const u = users.find(
            (x) => x.isDemo === false && (x.email === email || x.username === username),
          );
          return Promise.resolve(u ?? null);
        }
        if (typeof where.resetTokenHash === 'string') {
          const after = (where.resetTokenExpiresAt as { gt: Date }).gt;
          const u = users.find(
            (x) =>
              x.resetTokenHash === where.resetTokenHash &&
              x.resetTokenExpiresAt !== null &&
              x.resetTokenExpiresAt > after,
          );
          return Promise.resolve(u ?? null);
        }
        return Promise.resolve(null);
      },
      update: ({ where, data }: { where: { id: string }; data: Partial<User> }) => {
        const u = users.find((x) => x.id === where.id)!;
        Object.assign(u, data);
        return Promise.resolve(u);
      },
    },
    refreshToken: {
      updateMany: ({
        where,
        data,
      }: {
        where: { userId: string; revokedAt: null };
        data: { revokedAt: Date };
      }) => {
        let count = 0;
        for (const r of refresh) {
          if (r.userId === where.userId && r.revokedAt === null) {
            r.revokedAt = data.revokedAt;
            count++;
          }
        }
        return Promise.resolve({ count });
      },
    },
  };
  const config = { get: () => 'https://wealth.example' };
  // jwt and secrets are unused by the reset paths.
  return new AuthService(prisma as never, {} as never, config as never, {} as never);
}

function makeUser(over: Partial<User> = {}): User {
  return {
    id: 'u1',
    email: 'bill@example.com',
    username: 'bill',
    isDemo: false,
    passwordHash: 'old-hash',
    resetTokenHash: null,
    resetTokenExpiresAt: null,
    ...over,
  };
}

/** Run a reset request and pull the one-time token back out of the logged link. */
async function requestAndCaptureToken(service: AuthService, identifier: string) {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  await service.requestPasswordReset(identifier);
  const line = warn.mock.calls.map((c) => String(c[0])).find((m) => m.includes('/reinitialiser?'));
  warn.mockRestore();
  if (!line) return null;
  return new URL(line.slice(line.indexOf('https://'))).searchParams.get('token');
}

describe('password reset', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('logs a reset link with a token for a known user', async () => {
    const service = makeService([makeUser()]);
    const token = await requestAndCaptureToken(service, 'bill');
    expect(token).toMatch(/^[0-9a-f]{64}$/);
  });

  it('stores only the hash of the token, never the token itself', async () => {
    const users = [makeUser()];
    const service = makeService(users);
    const token = await requestAndCaptureToken(service, 'bill@example.com');
    expect(users[0]!.resetTokenHash).toBeTruthy();
    expect(users[0]!.resetTokenHash).not.toBe(token);
    expect(users[0]!.resetTokenExpiresAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it('does nothing for an unknown identifier (no enumeration)', async () => {
    const users = [makeUser()];
    const service = makeService(users);
    const token = await requestAndCaptureToken(service, 'ghost');
    expect(token).toBeNull();
    expect(users[0]!.resetTokenHash).toBeNull();
  });

  it('never issues a link for the demo account', async () => {
    const users = [makeUser({ isDemo: true, username: 'demo', email: 'demo@example.com' })];
    const service = makeService(users);
    expect(await requestAndCaptureToken(service, 'demo')).toBeNull();
    expect(users[0]!.resetTokenHash).toBeNull();
  });

  it('resets the password and revokes sessions with a valid token', async () => {
    const users = [makeUser()];
    const refresh: Refresh[] = [
      { id: 'r1', userId: 'u1', revokedAt: null },
      { id: 'r2', userId: 'u1', revokedAt: null },
    ];
    const service = makeService(users, refresh);
    const token = await requestAndCaptureToken(service, 'bill');
    await service.resetPassword(token!, 'a-brand-new-password');
    expect(await argon2.verify(users[0]!.passwordHash, 'a-brand-new-password')).toBe(true);
    expect(users[0]!.resetTokenHash).toBeNull();
    expect(refresh.every((r) => r.revokedAt !== null)).toBe(true);
  });

  /**
   * 410 and not the 400 this asserted until 2026-08-17. Both refusals this route can
   * produce were 400, so the screen could not tell them apart and showed "this link has
   * expired, ask for a new one" over a password refused for its length or its weakness.
   * The status is the only signal that survives translation, so it is what separates them.
   */
  it('rejects an invalid or expired token as gone', async () => {
    const service = makeService([makeUser()]);
    await expect(service.resetPassword('deadbeef', 'a-brand-new-password')).rejects.toBeInstanceOf(
      GoneException,
    );
  });

  it('consumes the token so it cannot be reused', async () => {
    const users = [makeUser()];
    const service = makeService(users);
    const token = await requestAndCaptureToken(service, 'bill');
    await service.resetPassword(token!, 'a-brand-new-password');
    await expect(service.resetPassword(token!, 'another-password-12')).rejects.toBeInstanceOf(
      GoneException,
    );
  });
});
