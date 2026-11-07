import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { randomBytes } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { SettingsService } from '../settings/settings.service';
import { MailService } from '../mail/mail.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { localeContext } from '../common/request-locale';
import type { AppConfig } from '../config/configuration';

/**
 * One refresh token, several requests at once.
 *
 * A refresh token is spent once: the session it belongs to moves on to a new one and the
 * old value stops working. Read the row, decide on what was read, then write, and that
 * holds only while nothing else is reading the same row: requests arriving together all
 * saw it unspent, so each opened a session of its own, and an actor holding a stolen
 * token could fan out renewals until it fired and come away with several sessions the
 * reader has to revoke one by one. Nothing about that can be seen without real
 * concurrency on a real database, which is why this file is live and loops: the hole is a
 * race, so a single trial proves nothing and a sequential one proves less.
 *
 * Ignored until `LIVE_DB_URL` is set, since it writes. From the repository root, with a
 * port and a container name of your own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-refresh -e POSTGRES_USER=rt -e POSTGRES_PASSWORD=rt \
 *     -e POSTGRES_DB=rt -p 55496:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://rt:rt@127.0.0.1:55496/rt?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/auth/refresh-rotation.live.test.ts
 *
 *   docker rm -fv badlen-db-refresh
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

const PASSWORD = 'correct-horse-battery-staple';
/** The concurrency the audit reproduced it at, and how many times it is tried. */
const AT_ONCE = 8;
const TRIALS = 5;

let prisma: PrismaClient;
const usernames: string[] = [];
let seq = 0;

function nextUsername(): string {
  const name = `refreshrace${seq++}`;
  usernames.push(name);
  return name;
}

/** The config keys the controller and the service read, and nothing else. */
function fakeConfig() {
  const values: Record<string, unknown> = {
    SECRET_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    REFRESH_TOKEN_TTL_DAYS: 7,
    REGISTRATION_ENABLED: true,
    DEMO_SEED_ENABLED: false,
    COOKIE_SECURE: false,
    WEB_ORIGIN: 'http://127.0.0.1:5173',
  };
  return {
    get: (key: string) => values[key],
    getOrThrow: (key: string) => {
      const v = values[key];
      if (v === undefined) throw new Error(`missing config ${key}`);
      return v;
    },
  } as unknown as ConfigService<AppConfig, true>;
}

/** The application the requests below are fired at, assembled as `main.ts` assembles it. */
async function startApp(): Promise<{ app: NestExpressApplication; base: string }> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      JwtModule.register({
        secret: 'live-refresh-rotation-secret',
        signOptions: { expiresIn: '15m' },
      }),
    ],
    controllers: [AuthController],
    providers: [
      AuthService,
      SettingsService,
      MailService,
      Reflector,
      { provide: ConfigService, useValue: fakeConfig() },
      { provide: SecretCryptoService, useFactory: () => new SecretCryptoService(fakeConfig()) },
      { provide: PrismaService, useValue: prisma as unknown as PrismaService },
      { provide: APP_GUARD, useClass: JwtAuthGuard },
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  app.use(cookieParser());
  app.use(localeContext());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  await app.listen(0);
  const { port } = app.getHttpServer().address() as { port: number };
  return { app, base: `http://127.0.0.1:${port}` };
}

/** The `refresh_token=` cookie out of a `Set-Cookie` list, as a browser would send it. */
function refreshCookie(res: Response): string | undefined {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .find((c) => c.startsWith('refresh_token='));
}

/** A fresh account with one session on it, and the refresh cookie that session holds. */
async function signedInUser(base: string): Promise<{ userId: string; cookie: string }> {
  const username = nextUsername();
  const signedIn = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: `${username}@example.test`, username, password: PASSWORD }),
  });
  expect(signedIn.status).toBe(201);
  const cookie = refreshCookie(signedIn);
  expect(cookie, 'signing up opened a session').toBeDefined();
  const { id } = (await signedIn.json()) as { id: string };
  return { userId: id, cookie: cookie as string };
}

describe.skipIf(!LIVE_DB_URL)('renewing one session from several requests at once', () => {
  let base = '';
  let app: NestExpressApplication;

  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
    await prisma.$connect();
    ({ app, base } = await startApp());
  });

  afterAll(async () => {
    await app?.close();
    if (usernames.length) {
      await prisma.user.deleteMany({ where: { username: { in: usernames } } });
    }
    await prisma?.$disconnect();
  });

  it('spends the token once, whoever else is carrying it', async () => {
    const { userId, cookie } = await signedInUser(base);
    let carried = cookie;

    for (let trial = 1; trial <= TRIALS; trial++) {
      const answers = await Promise.all(
        Array.from({ length: AT_ONCE }, () =>
          fetch(`${base}/api/auth/refresh`, { method: 'POST', headers: { cookie: carried } }),
        ),
      );
      const won = answers.filter((r) => r.status === 201);
      const refused = answers.filter((r) => r.status === 401);
      expect(
        { trial, won: won.length, refused: refused.length },
        'exactly one of them spends the token',
      ).toEqual({ trial, won: 1, refused: AT_ONCE - 1 });

      // The session is still one session: the losers opened none of their own, and the
      // winner renewed the row rather than writing a second one.
      const live = await prisma.refreshToken.count({
        where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      });
      expect(live, 'one live session after the renewal').toBe(1);

      // A losing attempt must not hand back a usable token either, or the race is free
      // to replay: the next trial carries the winner's, which is the only one left.
      const next = refreshCookie(won[0]);
      expect(next, 'the winner carries the rotated token').toBeDefined();
      carried = next as string;
    }
  });

  it('ends the renewed session when a token spent a while ago is presented again', async () => {
    const { userId, cookie } = await signedInUser(base);
    const renewed = await fetch(`${base}/api/auth/refresh`, {
      method: 'POST',
      headers: { cookie },
    });
    expect(renewed.status).toBe(201);
    // Past the grace two racing tabs get, without waiting it out.
    await prisma.refreshToken.updateMany({
      where: { userId, revokedAt: { not: null } },
      data: { revokedAt: new Date(Date.now() - 3_600_000) },
    });

    const replayed = await fetch(`${base}/api/auth/refresh`, {
      method: 'POST',
      headers: { cookie },
    });
    expect(replayed.status).toBe(401);
    const live = await prisma.refreshToken.count({ where: { userId, revokedAt: null } });
    expect(live, 'the session the copy was renewed into is over').toBe(0);
  });
});
