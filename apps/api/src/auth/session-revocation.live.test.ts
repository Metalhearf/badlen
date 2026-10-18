import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { SettingsService } from '../settings/settings.service';
import { MailService } from '../mail/mail.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard, SESSION_401 } from './jwt-auth.guard';
import { ReadOnlyGuard } from './read-only.guard';
import { localeContext } from '../common/request-locale';
import type { AppConfig } from '../config/configuration';

/**
 * The five ways badlen offers to end a session, each held against the credential the
 * ending is supposed to reach.
 *
 * All five write `revokedAt` on a `RefreshToken` row and nothing else, and the access
 * token used to be a self-contained `{sub}` that no table could contradict. So a
 * session the Connected devices screen reported as gone went on reading and writing for
 * the rest of its own fifteen minutes — and inside that window it could mint an API key
 * with no expiry, which turned a bounded window into standing access. The token now
 * names its session row and the guard asks that row, so an ending reaches it.
 *
 * Proved over HTTP against a real PostgreSQL rather than against the guard in isolation,
 * because what has to hold is the whole path: the pair that `issueTokens` mints, the
 * cookies the controller sets, the rotation that replaces a row, and the five revoking
 * statements. A unit of any one of them is green on the day another drops the claim.
 *
 * Ignored until `LIVE_DB_URL` is set, since it writes. From the repository root, with a
 * port and a container name of your own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-rev -e POSTGRES_USER=rev -e POSTGRES_PASSWORD=rev \
 *     -e POSTGRES_DB=rev -p 55438:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://rev:rev@127.0.0.1:55438/rev?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/auth/session-revocation.live.test.ts
 *
 *   docker rm -fv badlen-db-rev
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

const PASSWORD = 'une phrase de passe bien assez longue';
const OTHER_PASSWORD = 'une autre phrase de passe assez longue';

let prisma: PrismaClient;
let app: NestExpressApplication;
let base = '';
const usernames: string[] = [];
let seq = 0;

/** The config keys the controller and the service read, and nothing else. */
function fakeConfig() {
  const values: Record<string, unknown> = {
    SECRET_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    REFRESH_TOKEN_TTL_DAYS: 30,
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

async function startApp(): Promise<void> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      JwtModule.register({
        secret: 'live-session-revocation-secret',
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
      { provide: APP_GUARD, useClass: ReadOnlyGuard },
    ],
  }).compile();

  app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  app.use(cookieParser());
  app.use(localeContext());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  await app.listen(0);
  base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;
}

type Headers = Record<string, string>;

async function send(
  method: string,
  path: string,
  headers: Headers,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown>; setCookie: string[] }> {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'accept-language': 'fr', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return {
    status: res.status,
    body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
    setCookie: res.headers.getSetCookie(),
  };
}

/** The session cookies a sign-in hands back, in the form a browser sends them. */
function cookiesOf(setCookie: string[]): string {
  return setCookie
    .map((c) => c.split(';')[0]!)
    .filter((c) => c.startsWith('access_token=') || c.startsWith('refresh_token='))
    .join('; ');
}

const accessTokenOf = (cookies: string) =>
  /access_token=([^;]+)/.exec(cookies)?.[1] ?? 'no-access-token';

/** One session of one account: its cookies, and the access token on its own. */
interface Session {
  cookies: string;
  access: string;
}

const sessionOf = (setCookie: string[]): Session => {
  const cookies = cookiesOf(setCookie);
  return { cookies, access: accessTokenOf(cookies) };
};

async function register(): Promise<{ username: string; session: Session }> {
  const username = `revoke${seq++}`;
  usernames.push(username);
  const res = await send(
    'POST',
    '/auth/register',
    {},
    {
      email: `${username}@example.test`,
      username,
      password: PASSWORD,
    },
  );
  expect(`${username}: ${res.status} ${JSON.stringify(res.body)}`).toContain(`${username}: 201`);
  return { username, session: sessionOf(res.setCookie) };
}

async function signIn(username: string, password = PASSWORD): Promise<Session> {
  const res = await send('POST', '/auth/login', {}, { identifier: username, password });
  expect(`${username}: ${res.status} ${JSON.stringify(res.body)}`).toContain(`${username}: 201`);
  return sessionOf(res.setCookie);
}

/**
 * What the held access token can still do, asked as an actor would: the token alone, in
 * an Authorization header, with no cookie beside it. One read and one write, because a
 * revocation that only stops writes would still hand over the whole dataset.
 */
async function reach(access: string): Promise<{ read: number; write: number; code?: unknown }> {
  const auth = { authorization: `Bearer ${access}` };
  const read = await send('GET', '/auth/me', auth);
  const write = await send('PATCH', '/auth/me/preferences', auth, { lang: 'fr' });
  return { read: read.status, write: write.status, code: read.body.code };
}

async function expectLive(access: string): Promise<void> {
  const { read, write } = await reach(access);
  expect({ read, write }).toEqual({ read: 200, write: 200 });
}

async function expectEnded(access: string): Promise<void> {
  const { read, write, code } = await reach(access);
  expect({ read, write }).toEqual({ read: 401, write: 401 });
  // The browser renews on this marker rather than throwing the reader out, so an
  // ending the reader did not ask for still reads as an expiry to their own tab.
  expect(code).toBe(SESSION_401);
}

describe.skipIf(!LIVE_DB_URL)('a session that was ended stops reading and writing', () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL! }) });
    await prisma.$connect();
    await startApp();
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    for (const username of usernames) {
      await prisma.user.deleteMany({ where: { username } }).catch(() => undefined);
    }
    await prisma?.$disconnect();
  });

  it('ends it on signing out', async () => {
    const { session } = await register();
    await expectLive(session.access);

    const out = await send('POST', '/auth/logout', { cookie: session.cookies });
    expect(out.status).toBe(201);

    await expectEnded(session.access);
  }, 30_000);

  it('ends the others when one of them signs the others out', async () => {
    const { username, session: first } = await register();
    const second = await signIn(username);

    const out = await send('POST', '/auth/sessions/revoke-others', { cookie: second.cookies });
    expect(out.status).toBe(201);

    await expectEnded(first.access);
    // And the one that asked is untouched: "sign out the others" is not "sign out".
    await expectLive(second.access);
  }, 30_000);

  it('ends the one device revoked from the security page', async () => {
    const { username, session: first } = await register();
    const second = await signIn(username);

    const listed = await send('GET', '/auth/sessions', { cookie: second.cookies });
    const sessions = listed.body as unknown as { id: string; current: boolean }[];
    const other = sessions.find((s) => !s.current);
    expect(other).toBeDefined();

    const gone = await send('DELETE', `/auth/sessions/${other!.id}`, { cookie: second.cookies });
    expect(gone.status).toBe(200);

    await expectEnded(first.access);
    await expectLive(second.access);
  }, 30_000);

  it('ends every other session on a password change, and carries the changer over', async () => {
    const { username, session: first } = await register();
    const second = await signIn(username);

    const changed = await send(
      'POST',
      '/auth/password',
      { cookie: second.cookies },
      { currentPassword: PASSWORD, newPassword: OTHER_PASSWORD },
    );
    expect(changed.status).toBe(201);

    await expectEnded(first.access);
    // The route revokes the changer's session too and hands back a fresh pair, so the
    // reader who changed their password stays signed in on the new one and not the old.
    await expectEnded(second.access);
    await expectLive(sessionOf(changed.setCookie).access);
  }, 30_000);

  it('ends every session on a completed password reset', async () => {
    const { username, session } = await register();
    const token = randomBytes(32).toString('hex');
    await prisma.user.update({
      where: { username },
      data: {
        resetTokenHash: createHash('sha256').update(token).digest('hex'),
        resetTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const reset = await send(
      'POST',
      '/auth/reset-password',
      {},
      { token, password: OTHER_PASSWORD },
    );
    expect(reset.status).toBe(201);

    await expectEnded(session.access);
  }, 30_000);

  /**
   * The renewed pair has to name the row rotation just created. Without that the first
   * refresh would hand back a token the guard refuses, and a reader at the fifteen-minute
   * mark would be signed out mid-sentence on a session nobody ended.
   */
  it('carries a rotated session over, and leaves the rotated-away token behind', async () => {
    const { session } = await register();
    const rotated = await send('POST', '/auth/refresh', { cookie: session.cookies });
    expect(rotated.status).toBe(201);

    await expectLive(sessionOf(rotated.setCookie).access);
    // Rotation revokes the row it replaces, which is an ending like any other.
    await expectEnded(session.access);
  }, 30_000);
});
