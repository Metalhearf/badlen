import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { SettingsService } from '../settings/settings.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuthService } from './auth.service';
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
