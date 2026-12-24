import { describe, expect, it } from 'vitest';
import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { JwtService } from '@nestjs/jwt';
import type { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { emptyDatabase } from '../common/test-db';
import type { SecretCryptoService } from '../crypto/secret-crypto.service';
import type { MailService } from '../mail/mail.service';
import type { AppConfig } from '../config/configuration';

/**
 * What a revocation reaches.
 *
 * Signing out, signing the other devices out, revoking one of them, changing the
 * password and completing a reset all write `revokedAt` on a `RefreshToken` row and
 * nothing else. The access token used to be a self-contained `{sub}`, so none of the
 * five reached it: a session the security page reported as gone kept reading and
 * writing for the rest of the token's own fifteen minutes, and could mint an API key
 * with no expiry inside that window — a bounded window turned into standing access.
 *
 * The token now names the session row it was minted beside, and the guard asks that
 * row. These are the four answers that row can give.
 */

interface Session {
  userId: string;
  revokedAt: Date | null;
  expiresAt: Date;
}

const live = (): Session => ({
  userId: 'u1',
  revokedAt: null,
  expiresAt: new Date(Date.now() + 86_400_000),
});

async function guardOver(session: Session | null): Promise<JwtAuthGuard> {
  const { db, seed } = await emptyDatabase();
  await seed(
    'User',
    ['u1', 'u2'].map((id) => ({
      id,
      email: `${id}@example.test`,
      username: id,
      passwordHash: 'x',
    })),
  );
  if (session) await seed('RefreshToken', [{ id: 's1', tokenHash: 'h', ...session }]);
  return new JwtAuthGuard(
    { verifyAsync: () => Promise.resolve({ sub: 'u1', sid: 's1' }) } as unknown as JwtService,
    { getAllAndOverride: () => false } as unknown as Reflector,
    db,
  );
}

const context = () =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ cookies: { access_token: 'held' }, headers: {} }),
    }),
    getHandler: () => undefined,
    getClass: () => undefined,
  }) as unknown as ExecutionContext;

describe('an access token whose session ended', () => {
  it('is let through while its session stands', async () => {
    await expect((await guardOver(live())).canActivate(context())).resolves.toBe(true);
  });

  it.each([
    ['revoked, which is what all five endings write', { ...live(), revokedAt: new Date() }],
    ['expired on its own', { ...live(), expiresAt: new Date(Date.now() - 1000) }],
    ["another account's", { ...live(), userId: 'u2' }],
  ])('is refused when the session row is %s', async (_what, session) => {
    await expect((await guardOver(session)).canActivate(context())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  /** The cleanup service deletes a revoked row two days later: still ended. */
  it('is refused when the session row is gone altogether', async () => {
    await expect((await guardOver(null)).canActivate(context())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  /**
   * A token signed before the claim existed names nothing that can be revoked, so it is
   * over too. The reader does not see that: the refusal carries the guard's session
   * marker, and the browser renews against the refresh cookie the deploy left standing.
   */
  it('is refused when the token names no session at all', async () => {
    const { db, statements } = await emptyDatabase();
    const guard = new JwtAuthGuard(
      { verifyAsync: () => Promise.resolve({ sub: 'u1' }) } as unknown as JwtService,
      { getAllAndOverride: () => false } as unknown as Reflector,
      db,
    );
    await expect(guard.canActivate(context())).rejects.toBeInstanceOf(UnauthorizedException);
    // A token without a session is not looked up.
    expect(statements()).toEqual([]);
  });
});

describe('the pair a sign-in hands out', () => {
  it('signs the access token with the session row it just created', async () => {
    const { db, seed } = await emptyDatabase();
    await seed('User', [{ id: 'u1', email: 'u1@example.test', username: 'u1', passwordHash: 'x' }]);
    let signed: Record<string, unknown> = {};
    const service = new AuthService(
      db,
      {
        signAsync: (payload: Record<string, unknown>) => {
          signed = payload;
          return Promise.resolve('token');
        },
      } as unknown as JwtService,
      { get: () => 7 } as unknown as ConfigService<AppConfig, true>,
      {} as unknown as SecretCryptoService,
      {} as unknown as MailService,
    );

    await service.issueTokens('u1');
    const [row] = await db.orm.public.RefreshToken.all();
    expect(signed).toEqual({ sub: 'u1', sid: row!.id });
  });
});
