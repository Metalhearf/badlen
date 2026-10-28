// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import * as argon2 from 'argon2';
import type { CookieOptions, Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { FakePrisma } from '../common/fake-prisma';
import { SettingsService } from '../settings/settings.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';

/**
 * An unticked "Remember me" asks for a refresh cookie that dies with the browser. Every
 * renewal used to reissue it dated seven days ahead, so the next person on a shared
 * computer reopened the reader's session; the demonstration's cookie went the same way.
 */
const PASSWORD = 'correct-horse-battery-staple';
let passwordHash: string;

beforeAll(async () => {
  passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
});

function makeController() {
  const db = new FakePrisma();
  db.seed('user', [
    {
      id: 'u1',
      email: 'ada@example.test',
      username: 'ada',
      passwordHash,
      isDemo: false,
      totpEnabled: false,
    },
    { id: 'demo', email: 'demo@example.test', username: 'demo', isDemo: true },
  ]);
  const values: Record<string, unknown> = {
    REFRESH_TOKEN_TTL_DAYS: 7,
    DEMO_SEED_ENABLED: true,
    COOKIE_SECURE: false,
  };
  const config = { get: (key: string) => values[key] } as unknown as ConfigService<AppConfig, true>;
  const prisma = db.client() as PrismaService;
  const auth = new AuthService(
    prisma,
    { signAsync: () => Promise.resolve('access') } as never,
    config,
    {} as never,
    {} as never,
  );
  const ctrl = new AuthController(auth, config, new SettingsService(prisma));
  let jar: Record<string, { value: string; options: CookieOptions }> = {};
  const res = {
    cookie: (name: string, value: string, options: CookieOptions) => {
      jar[name] = { value, options };
    },
  } as unknown as Response;
  const req = () =>
    ({
      headers: {},
      ip: '127.0.0.1',
      cookies: { refresh_token: jar.refresh_token?.value },
    }) as unknown as Request;
  const refreshCookie = () => {
    const cookie = jar.refresh_token!;
    jar = {};
    return cookie.options;
  };
  return { ctrl, res, req, refreshCookie };
}

const dated = (o: CookieOptions) => o.expires !== undefined || o.maxAge !== undefined;

describe('the refresh cookie keeps the kind the reader chose', () => {
  it('stays a browser-session cookie through a renewal and a password change', async () => {
    const { ctrl, res, req, refreshCookie } = makeController();
    await ctrl.login({ identifier: 'ada', password: PASSWORD, rememberMe: false }, req(), res);
    let r = req();
    expect(dated(refreshCookie())).toBe(false);

    await ctrl.refresh(r, res);
    r = req();
    expect(dated(refreshCookie())).toBe(false);

    await ctrl.changePassword(
      { id: 'u1' },
      { currentPassword: PASSWORD, newPassword: 'another-long-passphrase-2026' },
      r,
      res,
    );
    expect(dated(refreshCookie())).toBe(false);
  });

  it('keeps a remembered session dated through a renewal', async () => {
    const { ctrl, res, req, refreshCookie } = makeController();
    await ctrl.login({ identifier: 'ada', password: PASSWORD, rememberMe: true }, req(), res);
    const r = req();
    expect(dated(refreshCookie())).toBe(true);
    await ctrl.refresh(r, res);
    expect(dated(refreshCookie())).toBe(true);
  });

  it('never dates the demonstration cookie, renewed or not', async () => {
    const { ctrl, res, req, refreshCookie } = makeController();
    await ctrl.demoLogin(req(), res);
    const r = req();
    expect(dated(refreshCookie())).toBe(false);
    await ctrl.refresh(r, res);
    expect(dated(refreshCookie())).toBe(false);
  });
});
