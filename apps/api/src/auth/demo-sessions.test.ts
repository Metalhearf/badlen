// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { FakePrisma } from '../common/fake-prisma';
import type { PrismaService } from '../prisma/prisma.service';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';

/**
 * The demonstration account is one row shared by every visitor, so its sessions are
 * strangers' sessions: each visitor sees their own and nobody else's, and none of them
 * outlives the operator turning the demonstration off.
 */
function makeAuth() {
  const db = new FakePrisma();
  db.seed('user', [
    { id: 'demo', isDemo: true },
    { id: 'u1', isDemo: false },
  ]);
  const config = {
    get: (key: keyof AppConfig) => (key === 'REFRESH_TOKEN_TTL_DAYS' ? 7 : undefined),
  } as unknown as ConfigService<AppConfig, true>;
  const auth = new AuthService(
    db.client() as PrismaService,
    { signAsync: () => Promise.resolve('access') } as never,
    config,
    {} as never,
    {} as never,
  );
  return { auth, db };
}

describe('sessions of the demonstration account', () => {
  it('lists only the caller own session to each visitor', async () => {
    const { auth } = makeAuth();
    const one = await auth.issueTokens('demo', 'VisitorOne/1.0', '198.51.100.7');
    const two = await auth.issueTokens('demo', 'VisitorTwo/2.0', '203.0.113.9');
    const seen = await auth.listSessions('demo', two.refreshToken);
    expect(seen.map((s) => s.userAgent)).toEqual(['VisitorTwo/2.0']);
    expect((await auth.listSessions('demo', one.refreshToken)).map((s) => s.ip)).toEqual([
      '198.51.100.7',
    ]);
  });

  it('still lists every session of an ordinary account', async () => {
    const { auth } = makeAuth();
    await auth.issueTokens('u1', 'Laptop', '203.0.113.1');
    const phone = await auth.issueTokens('u1', 'Phone', '203.0.113.2');
    expect(await auth.listSessions('u1', phone.refreshToken)).toHaveLength(2);
  });

  it('refuses to renew a demo session once the demonstration is off, and ends it', async () => {
    const { auth, db } = makeAuth();
    const opened = await auth.issueTokens('demo', 'Visitor', '198.51.100.7');
    await expect(auth.rotate(opened.refreshToken, false)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(db.rows('refreshToken').every((r) => r.revokedAt)).toBe(true);
  });

  it('renews an ordinary session whatever the demonstration does', async () => {
    const { auth } = makeAuth();
    const opened = await auth.issueTokens('u1', 'Laptop', '203.0.113.1');
    await expect(auth.rotate(opened.refreshToken, false)).resolves.toHaveProperty('refreshToken');
  });
});
