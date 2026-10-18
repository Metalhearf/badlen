import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { SettingsService, DEMO_KEY } from '../settings/settings.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuthService } from './auth.service';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';

/**
 * With demo mode off the sign-in screen must stop offering the demo and the
 * endpoint must refuse it, even though the seeded account is still in the
 * database (turning the mode off is non-destructive on purpose).
 */
function makeController(opts: { envEnabled: boolean; persisted?: Record<string, string> }) {
  const rows = opts.persisted ?? {};
  const prisma = {
    appSetting: {
      findUnique: ({ where }: { where: { key: string } }) =>
        Promise.resolve(where.key in rows ? { key: where.key, value: rows[where.key] } : null),
    },
  } as unknown as PrismaService;
  const issued: string[] = [];
  const auth = {
    findDemoUser: () => Promise.resolve({ id: 'demo-1', username: 'demo' }),
    // What the sign-in route gets once the password checks out: the account it belongs
    // to, demonstration or not.
    validateUser: ({ identifier }: { identifier: string }) =>
      Promise.resolve(
        identifier === 'demo'
          ? { id: 'demo-1', username: 'demo', isDemo: true }
          : { id: 'u-1', username: 'ada', isDemo: false },
      ),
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
      key === 'DEMO_SEED_ENABLED' ? opts.envEnabled : key === 'COOKIE_SECURE' ? false : undefined,
  } as unknown as ConfigService<AppConfig, true>;
  const ctrl = new AuthController(auth, config, new SettingsService(prisma));
  const req = { headers: {}, ip: '127.0.0.1' } as unknown as Request;
  const res = { cookie: () => undefined } as unknown as Response;
  return { ctrl, req, res, issued };
}

describe('demo sign-in gate', () => {
  it('refuses the demo login when demo mode is off', async () => {
    const { ctrl, req, res, issued } = makeController({
      envEnabled: true,
      persisted: { [DEMO_KEY]: 'false' },
    });
    await expect(ctrl.demoLogin(req, res)).rejects.toBeInstanceOf(ForbiddenException);
    expect(issued).toEqual([]);
  });

  it('stops advertising the demo on the sign-in screen when it is off', async () => {
    const { ctrl } = makeController({ envEnabled: true, persisted: { [DEMO_KEY]: 'false' } });
    await expect(ctrl.authConfig()).resolves.toMatchObject({ demoAvailable: false });
  });

  it('refuses the demo account on the ordinary sign-in route when demo mode is off', async () => {
    // The credentials are published in the project's own documentation, so a route that
    // checks nothing else hands out the account the administrator just closed.
    const { ctrl, req, res, issued } = makeController({
      envEnabled: true,
      persisted: { [DEMO_KEY]: 'false' },
    });
    await expect(
      ctrl.login({ identifier: 'demo', password: 'demo' }, req, res),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(issued).toEqual([]);
  });

  it('lets an ordinary account sign in while demo mode is off', async () => {
    const { ctrl, req, res, issued } = makeController({
      envEnabled: true,
      persisted: { [DEMO_KEY]: 'false' },
    });
    await ctrl.login({ identifier: 'ada', password: 'correct horse' }, req, res);
    expect(issued).toEqual(['u-1']);
  });

  it('signs the demo account in through either route while demo mode is on', async () => {
    const { ctrl, req, res, issued } = makeController({
      envEnabled: false,
      persisted: { [DEMO_KEY]: 'true' },
    });
    await ctrl.login({ identifier: 'demo', password: 'demo' }, req, res);
    expect(issued).toEqual(['demo-1']);
  });

  it('signs in and advertises the demo when demo mode is on', async () => {
    const { ctrl, req, res, issued } = makeController({
      envEnabled: false,
      persisted: { [DEMO_KEY]: 'true' },
    });
    await expect(ctrl.authConfig()).resolves.toMatchObject({ demoAvailable: true });
    await ctrl.demoLogin(req, res);
    expect(issued).toEqual(['demo-1']);
  });
});
