import { describe, it, expect } from 'vitest';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { cheapHash } from '../common/cheap-hash';
import { FakePrisma } from '../common/fake-prisma';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { SettingsService } from '../settings/settings.service';
import type { PrismaService } from '../prisma/prisma.service';
import { AuthService, hashToken } from './auth.service';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';

/**
 * `POST /auth/demo` opens the demonstration account only where it is seeded, which
 * `validateEnv` never allows in production: a real instance has no such door.
 */
function makeController(seeded: boolean) {
  const prisma = {
    appSetting: { findUnique: () => Promise.resolve(null) },
  } as unknown as PrismaService;
  const issued: string[] = [];
  const auth = {
    findDemoUser: () => Promise.resolve({ id: 'demo-1', username: 'demo' }),
    issueTokens: (userId: string) => {
      issued.push(userId);
      return Promise.resolve({
        accessToken: 'a',
        refreshToken: 'r',
        refreshExpiresAt: new Date(0),
      });
    },
  } as unknown as AuthService;
  const config = {
    get: (key: keyof AppConfig) =>
      key === 'DEMO_SEED_ENABLED' ? seeded : key === 'REGISTRATION_ENABLED',
  } as unknown as ConfigService<AppConfig, true>;
  const ctrl = new AuthController(auth, config, new SettingsService(prisma));
  const req = { headers: {}, ip: '127.0.0.1' } as unknown as Request;
  const res = { cookie: () => undefined } as unknown as Response;
  return { ctrl, req, res, issued };
}

describe('demo sign-in gate', () => {
  it('refuses the demo login where the demonstration is not seeded', async () => {
    const { ctrl, req, res, issued } = makeController(false);
    await expect(ctrl.demoLogin(req, res)).rejects.toBeInstanceOf(ForbiddenException);
    expect(issued).toEqual([]);
  });

  it('signs the demo account in where it is seeded', async () => {
    const { ctrl, req, res, issued } = makeController(true);
    await ctrl.demoLogin(req, res);
    expect(issued).toEqual(['demo-1']);
  });

  it('says nothing of a demonstration on the sign-in screen', async () => {
    const { ctrl } = makeController(true);
    await expect(ctrl.authConfig()).resolves.toEqual({ registrationEnabled: true });
  });
});

/**
 * The switch decides, not the account's absence: a demonstration seeded by an earlier
 * start answers to a published password, so it opens only while the switch is on.
 */
describe('the demonstration account behind its switch', () => {
  async function makeAuth(seeded: boolean) {
    const db = new FakePrisma();
    db.seed('user', [
      {
        id: 'demo-1',
        email: 'demo@example.test',
        username: 'demo',
        passwordHash: await cheapHash('demo'),
        isDemo: true,
        totpEnabled: false,
      },
    ]);
    db.seed('refreshToken', [
      {
        id: 's1',
        userId: 'demo-1',
        tokenHash: hashToken('refresh'),
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
        createdAt: new Date(),
        persistent: false,
      },
    ]);
    const values: Record<string, unknown> = {
      DEMO_SEED_ENABLED: seeded,
      REFRESH_TOKEN_TTL_DAYS: 1,
    };
    const config = { get: (key: string) => values[key] } as unknown as ConfigService<
      AppConfig,
      true
    >;
    return new AuthService(
      db.client() as PrismaService,
      { signAsync: () => Promise.resolve('access') } as never,
      config,
      {} as never,
      {} as never,
    );
  }

  it('refuses its password and its renewal while the demonstration is off', async () => {
    const auth = await makeAuth(false);
    await expect(
      auth.validateUser({ identifier: 'demo', password: 'demo' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(auth.rotate('refresh')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('lets both through while it is on', async () => {
    const auth = await makeAuth(true);
    await expect(
      auth.validateUser({ identifier: 'demo', password: 'demo' }),
    ).resolves.toMatchObject({
      username: 'demo',
    });
    await expect(auth.rotate('refresh')).resolves.toMatchObject({ accessToken: 'access' });
  });
});
