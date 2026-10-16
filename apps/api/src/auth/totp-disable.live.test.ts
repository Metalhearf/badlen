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
import { createGuardrails, generateSync } from 'otplib';
import { PrismaClient } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { SettingsService } from '../settings/settings.service';
import { MailService } from '../mail/mail.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { ReadOnlyGuard } from './read-only.guard';
import { localeContext } from '../common/request-locale';
import type { AppConfig } from '../config/configuration';

/**
 * Turning the second factor off, over HTTP, on both sides of a lost encryption key.
 *
 * The stored TOTP secret is encrypted with `SECRET_ENCRYPTION_KEY`. Restore a backup
 * into an instance whose key is not the one that wrote it and the secret is still
 * there, still enabled, and unopenable: the authenticator paired with the account
 * produces codes nothing can check. A `POST /auth/2fa/disable` that asks for a code in
 * that state refuses every one of them for ever, and the account stays on a second factor
 * with nothing but recovery codes left, one spent per sign-in. So: when, and only when,
 * the stored secret cannot be decrypted, the password turns it off.
 *
 * Both halves of that sentence are load-bearing, so both are proved here, and proved
 * end to end rather than by calling the service: a real HTTP request, the global
 * validation pipe, the JWT guard, the read-only guard, a real PostgreSQL, and the real
 * AES-GCM service. What a unit test cannot say is exactly what matters here, that the
 * route in front of a session is what refuses.
 *
 * The lost key is played the only way it can honestly be played: the rows are written by
 * an application holding one key, then the
 * same rows are met by an application holding another. Two Nest applications over one
 * database, which is a restore under a different `SECRET_ENCRYPTION_KEY` with the
 * `pg_dump` left out.
 *
 * Ignored until `LIVE_DB_URL` is set, since it writes. From the repository root, with
 * a port and a container name of your own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-2fa -e POSTGRES_USER=tfa -e POSTGRES_PASSWORD=tfa \
 *     -e POSTGRES_DB=tfa -p 55436:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://tfa:tfa@127.0.0.1:55436/tfa?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/auth/totp-disable.live.test.ts
 *
 *   docker rm -fv badlen-db-2fa
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

/** Two 32-byte keys: the one that writes the secret, and the one that meets it later. */
const KEY_WRITTEN_WITH = randomBytes(32).toString('base64');
const KEY_RESTORED_UNDER = randomBytes(32).toString('base64');

const PASSWORD = 'correct-horse-battery-staple';
const OTHER_PASSWORD = 'not-the-password-at-all';

// Same widening `totp.ts` applies, so a secret this build mints verifies here too.
const guardrails = createGuardrails({ MIN_SECRET_BYTES: 10 });
const codeFor = (secret: string) => generateSync({ secret, guardrails });

// The step a TOTP code covers, and the code belonging to the step after this one.
//
// A code is spent once: `User.totpLastStep` is raised to the step of every code the
// application accepts, and a code at or below that watermark is refused as a replay.
// Turning 2FA on spends the current step, so a disable call a few hundred milliseconds
// later is inside that same step and cannot reuse the code that armed the account. It
// needs one from further along, which is what an authenticator would be showing by the
// time a reader typed it anyway.
//
// Asked for by timestamp rather than waited out: the route verifies with one step of
// drift tolerance either side, so the next step's code is accepted the moment it is
// sent, and the suite spends no wall-clock second on it. It is above the watermark on
// both sides of a step boundary, since a step that turns over between the two calls
// moves the watermark and this code by one together.
const STEP_SECONDS = 30;
const nextCodeFor = (secret: string) =>
  generateSync({ secret, guardrails, epoch: Math.floor(Date.now() / 1000) + STEP_SECONDS });

let prisma: PrismaClient;
const usernames: string[] = [];
let seq = 0;

/** A username nobody else in the shared live database uses, cleaned up by prefix. */
function nextUsername(): string {
  const name = `tfadisable${seq++}`;
  usernames.push(name);
  return name;
}

/** The config keys the controller and the service read, and nothing else. */
function fakeConfig(encryptionKey: string) {
  const values: Record<string, unknown> = {
    SECRET_ENCRYPTION_KEY: encryptionKey,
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

/**
 * A whole application on the live database, holding one encryption key.
 *
 * Assembled the way `main.ts` assembles it in every respect a request to
 * `/api/auth/*` passes through: cookie parser, locale context, `api` prefix, the same
 * validation pipe, and both global guards. Calling it twice with two keys is what
 * makes the restore under another key playable inside one test file.
 */
async function startApp(
  encryptionKey: string,
): Promise<{ app: NestExpressApplication; base: string }> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      JwtModule.register({
        secret: 'live-2fa-disable-jwt-secret',
        signOptions: { expiresIn: '15m' },
      }),
    ],
    controllers: [AuthController],
    providers: [
      AuthService,
      SettingsService,
      MailService,
      Reflector,
      { provide: ConfigService, useValue: fakeConfig(encryptionKey) },
      {
        provide: SecretCryptoService,
        useFactory: () => new SecretCryptoService(fakeConfig(encryptionKey)),
      },
      { provide: PrismaService, useValue: prisma as unknown as PrismaService },
      { provide: APP_GUARD, useClass: JwtAuthGuard },
      { provide: APP_GUARD, useClass: ReadOnlyGuard },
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
  const port = (app.getHttpServer().address() as { port: number }).port;
  return { app, base: `http://127.0.0.1:${port}` };
}

/** A POST carrying the session cookie, answered as status plus parsed body. */
async function post(
  base: string,
  path: string,
  body: unknown,
  cookie?: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${base}/api${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'accept-language': 'fr',
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function get(
  base: string,
  path: string,
  cookie: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${base}/api${path}`, {
    headers: { 'accept-language': 'fr', cookie },
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

/** The access-token cookie a sign-in hands back, in the form a browser sends it. */
function sessionCookie(setCookie: string[]): string {
  return setCookie
    .map((c) => c.split(';')[0])
    .filter((c) => c.startsWith('access_token=') || c.startsWith('refresh_token='))
    .join('; ');
}

/**
 * An account with the second factor really on: registered, signed in, set up and
 * enabled through the routes, with the secret its authenticator would hold.
 */
async function accountWithTotpOn(
  base: string,
  password = PASSWORD,
): Promise<{
  username: string;
  cookie: string;
  secret: string;
  recoveryCodes: string[];
}> {
  const username = nextUsername();
  const registered = await post(base, '/auth/register', {
    email: `${username}@example.test`,
    username,
    password,
  });
  expect(registered.status).toBe(201);

  const signedIn = await signIn(base, { identifier: username, password });
  expect(signedIn.status).toBe(201);
  const cookie = signedIn.cookie;

  const setup = await post(base, '/auth/2fa/setup', {}, cookie);
  expect(setup.status).toBe(201);
  const secret = setup.body.secret as string;

  const enabled = await post(base, '/auth/2fa/enable', { code: codeFor(secret) }, cookie);
  expect(enabled.status).toBe(201);
  const recoveryCodes = enabled.body.recoveryCodes as string[];
  expect(recoveryCodes.length).toBeGreaterThan(0);

  return { username, cookie, secret, recoveryCodes };
}

/** Sign in and hand back the cookies, or fail loudly with what the screen answered. */
async function signIn(
  base: string,
  body: Record<string, unknown>,
): Promise<{ status: number; cookie: string; message?: string }> {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'accept-language': 'fr' },
    body: JSON.stringify(body),
  });
  const cookie = res.ok ? sessionCookie(res.headers.getSetCookie()) : '';
  const answered = (await res.json()) as { message?: string };
  return { status: res.status, cookie, message: answered.message };
}

/** What the database holds for an account, which is where "erased" has to be true. */
async function rowOf(username: string) {
  return prisma.user.findFirstOrThrow({
    where: { username },
    select: { totpEnabled: true, totpSecret: true, recoveryCodes: true },
  });
}

describe.skipIf(!LIVE_DB_URL)('turning 2FA off, over HTTP, against a real database', () => {
  let readable: { app: NestExpressApplication; base: string };
  let restored: { app: NestExpressApplication; base: string };

  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
    await prisma.$connect();
    readable = await startApp(KEY_WRITTEN_WITH);
    // The same database met by an application holding another key: a restore under a
    // different SECRET_ENCRYPTION_KEY, minus the dump and reload that change nothing
    // about what the rows contain.
    restored = await startApp(KEY_RESTORED_UNDER);
  });

  afterAll(async () => {
    await readable?.app.close();
    await restored?.app.close();
    if (usernames.length) {
      await prisma.user.deleteMany({ where: { username: { in: usernames } } });
    }
    await prisma?.$disconnect();
  });

  describe('while the stored secret still opens', () => {
    it('refuses an empty body, refuses a wrong code, and accepts the right one', async () => {
      const { username, cookie, secret } = await accountWithTotpOn(readable.base);

      const nothing = await post(readable.base, '/auth/2fa/disable', {}, cookie);
      expect(nothing.status).toBe(400);
      expect(nothing.body.message).toBe('Code invalide');
      expect((await rowOf(username)).totpEnabled).toBe(true);

      const wrong = await post(readable.base, '/auth/2fa/disable', { code: '000000' }, cookie);
      expect(wrong.status).toBe(400);
      expect(wrong.body.message).toBe('Code invalide');
      expect((await rowOf(username)).totpEnabled).toBe(true);

      // An unspent code, since arming the account above spent the current step's.
      const right = await post(
        readable.base,
        '/auth/2fa/disable',
        { code: nextCodeFor(secret) },
        cookie,
      );
      expect(right.status).toBe(201);

      const after = await rowOf(username);
      expect(after.totpEnabled).toBe(false);
      expect(after.totpSecret).toBeNull();
      expect(after.recoveryCodes).toEqual([]);
    });

    it('does not let the password stand in for the code', async () => {
      const { username, cookie, secret } = await accountWithTotpOn(readable.base);

      // The whole degraded path, asked for by name, on an account it does not apply to.
      const asked = await post(readable.base, '/auth/2fa/disable', { password: PASSWORD }, cookie);
      expect(asked.status).toBe(400);
      expect(asked.body.message).toBe('Code invalide');
      expect((await rowOf(username)).totpEnabled).toBe(true);

      // And with a wrong code beside it, in case a right password rescued a bad code.
      const both = await post(
        readable.base,
        '/auth/2fa/disable',
        { password: PASSWORD, code: '000000' },
        cookie,
      );
      expect(both.status).toBe(400);
      expect(both.body.message).toBe('Code invalide');
      expect((await rowOf(username)).totpEnabled).toBe(true);

      // The code is still the one thing that works, so nothing above merely broke it.
      // Unspent, for the same reason as the test above.
      const right = await post(
        readable.base,
        '/auth/2fa/disable',
        { code: nextCodeFor(secret) },
        cookie,
      );
      expect(right.status).toBe(201);
      expect((await rowOf(username)).totpEnabled).toBe(false);
    });

    it('says the secret is readable, which is what the card offers a code on', async () => {
      const { cookie } = await accountWithTotpOn(readable.base);
      const status = await get(readable.base, '/auth/2fa/status', cookie);
      expect(status.status).toBe(200);
      expect(status.body.enabled).toBe(true);
      expect(status.body.secretReadable).toBe(true);
    });
  });

  describe('once the instance runs on another SECRET_ENCRYPTION_KEY', () => {
    it('accepts the password, refuses an empty body, and erases what it clears', async () => {
      // Armed under the first key, met under the second: the row is intact and the
      // secret in it is unopenable, which is the whole of the restored situation.
      const { username, secret, recoveryCodes } = await accountWithTotpOn(readable.base);

      // Signed in the way this reader has to sign in since the restore: the code the
      // authenticator shows is refused, and a recovery code is spent to get through.
      // That cost, one code per sign-in out of ten, is what has no end today.
      const refused = await signIn(restored.base, {
        identifier: username,
        password: PASSWORD,
        code: codeFor(secret),
      });
      expect(refused.status).toBe(401);
      const through = await signIn(restored.base, {
        identifier: username,
        password: PASSWORD,
        recoveryCode: recoveryCodes[0],
      });
      expect(through.status).toBe(201);
      const cookie = through.cookie;

      const status = await get(restored.base, '/auth/2fa/status', cookie);
      expect(status.body.enabled).toBe(true);
      expect(status.body.secretReadable).toBe(false);

      // The code the authenticator is showing at this very second, which is right, and
      // which this instance cannot check. It must not be called invalid.
      const withCode = await post(
        restored.base,
        '/auth/2fa/disable',
        { code: codeFor(secret) },
        cookie,
      );
      expect(withCode.status).toBe(400);
      expect(withCode.body.message).toContain('illisible');
      expect(withCode.body.message).toContain('clé de chiffrement');
      expect(withCode.body.message).not.toBe('Code invalide');
      expect((await rowOf(username)).totpEnabled).toBe(true);

      const nothing = await post(restored.base, '/auth/2fa/disable', {}, cookie);
      expect(nothing.status).toBe(400);
      expect(nothing.body.message).toContain('illisible');
      expect((await rowOf(username)).totpEnabled).toBe(true);

      const wrongPassword = await post(
        restored.base,
        '/auth/2fa/disable',
        { password: OTHER_PASSWORD },
        cookie,
      );
      expect(wrongPassword.status).toBe(401);
      expect(wrongPassword.body.message).toBe('Mot de passe incorrect');
      expect((await rowOf(username)).totpEnabled).toBe(true);

      const right = await post(restored.base, '/auth/2fa/disable', { password: PASSWORD }, cookie);
      expect(right.status).toBe(201);

      // Erased whole: no flag, no unreadable secret left to be found later, and no
      // recovery codes standing for a second factor that is gone.
      const after = await rowOf(username);
      expect(after.totpEnabled).toBe(false);
      expect(after.totpSecret).toBeNull();
      expect(after.recoveryCodes).toEqual([]);

      // And the door is open again: the password alone signs this account in, with no
      // code to produce and no recovery code left to spend.
      const back = await signIn(restored.base, { identifier: username, password: PASSWORD });
      expect(back.status).toBe(201);
    });

    it('refuses the password to a session that is not the account holder', async () => {
      const target = await accountWithTotpOn(readable.base, PASSWORD);
      // A second reader, on the same instance, with a password of their own.
      const other = await accountWithTotpOn(readable.base, OTHER_PASSWORD);
      const otherSession = await signIn(restored.base, {
        identifier: other.username,
        password: OTHER_PASSWORD,
        recoveryCode: other.recoveryCodes[0],
      });
      expect(otherSession.status).toBe(201);

      // Somebody else's password, sent from this session. The route acts on the session
      // it was called with, so the password it verifies is that session's own: knowing
      // another reader's password buys nothing here, and neither account moves.
      const attempt = await post(
        restored.base,
        '/auth/2fa/disable',
        { password: PASSWORD },
        otherSession.cookie,
      );
      expect(attempt.status).toBe(401);
      expect(attempt.body.message).toBe('Mot de passe incorrect');
      expect((await rowOf(target.username)).totpEnabled).toBe(true);
      expect((await rowOf(other.username)).totpEnabled).toBe(true);

      // With no session at all it does not get as far as the password.
      const anonymous = await post(restored.base, '/auth/2fa/disable', { password: PASSWORD });
      expect(anonymous.status).toBe(401);
      expect((await rowOf(target.username)).totpEnabled).toBe(true);
    });
  });
});
