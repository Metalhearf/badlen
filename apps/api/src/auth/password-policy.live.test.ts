import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as argon2 from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { PASSWORD_MIN_LENGTH } from '@badlen/shared';
import { PrismaClient } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { SettingsService } from '../settings/settings.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { ReadOnlyGuard } from './read-only.guard';
import { localeContext } from '../common/request-locale';

/**
 * The half of the password policy that is easy to get catastrophically wrong: a minimum
 * that locks out the accounts that predate it.
 *
 * Moving the floor — up to fifteen on 2026-08-15, back down to twelve on 2026-08-17 — is
 * only safe because the floor lives
 * on the routes where a password is chosen and nowhere near the one that checks it. That
 * sentence is cheap to write and cheap to break — a `@MinLength` copied onto `LoginDto`
 * by somebody tidying up would read as an improvement and would shut the owner out of
 * their own instance on the next deploy, with a refusal about length in front of a
 * password that is perfectly correct.
 *
 * So it is proved over HTTP against a real PostgreSQL rather than by validating a DTO:
 * the real controller, the real global validation pipe, the real Argon2 verification.
 * Both readers who cannot be locked out are played:
 *
 *   - the demonstration account, whose password is four characters and whose hash the
 *     seeding writes straight into the row (the password is read out of
 *     `demo-seed.service.ts` here, so changing it there moves this test with it);
 *   - an account created under the older ten-character rule, which is every account on
 *     every instance that has been running for a while, the owner's included.
 *
 * And the other direction, on the same accounts and in the same file, because a rule
 * that refuses nothing is the other way to get this wrong: neither of them may *choose*
 * a password under the new minimum.
 *
 * Ignored until `LIVE_DB_URL` is set, since it writes. From the repository root, with a
 * port and a container name of your own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-pw -e POSTGRES_USER=pw -e POSTGRES_PASSWORD=pw \
 *     -e POSTGRES_DB=pw -p 55437:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://pw:pw@127.0.0.1:55437/pw?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/auth/password-policy.live.test.ts
 *
 *   docker rm -fv badlen-db-pw
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

/**
 * The demonstration account's password, read off the seeding rather than retyped.
 *
 * `createUser` writes `argon2.hash('demo', …)` into the row directly, and that is the
 * whole reason the account survives any policy: it never passes through a DTO. Reading
 * the literal keeps this file honest if the maintainer ever changes it.
 */
function demoPasswordFromSeeding(): string {
  const source = readFileSync(join(__dirname, '../demo/demo-seed.service.ts'), 'utf8');
  const match = /passwordHash:\s*await argon2\.hash\('([^']*)'/.exec(source);
  if (!match) throw new Error('demo-seed.service.ts no longer hashes a literal password');
  return match[1]!;
}

const DEMO_PASSWORD = demoPasswordFromSeeding();

/** What an account made under the older rule holds: ten characters, and still valid. */
const LEGACY_PASSWORD = 'dix-carac0';

/** A password the new policy accepts, for the other end of every assertion. */
const CONFORMING_PASSWORD = 'une phrase de passe bien assez longue';

let prisma: PrismaClient;
const usernames: string[] = [];
let seq = 0;

function nextUsername(): string {
  const name = `pwpolicy${seq++}`;
  usernames.push(name);
  return name;
}

/** The config keys the controller and the service read, and nothing else. */
function fakeConfig() {
  const values: Record<string, unknown> = {
    SECRET_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    REFRESH_TOKEN_TTL_DAYS: 30,
    REGISTRATION_ENABLED: true,
    DEMO_SEED_ENABLED: true,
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
  } as unknown as ConfigService;
}

let base = '';
let app: NestExpressApplication;

/** The application as `main.ts` assembles it, for everything a /api/auth/* request meets. */
async function startApp(): Promise<void> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      JwtModule.register({
        secret: 'live-password-policy-secret',
        signOptions: { expiresIn: '15m' },
      }),
    ],
    controllers: [AuthController],
    providers: [
      AuthService,
      SettingsService,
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

async function post(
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

/** The session cookies a sign-in hands back, in the form a browser sends them. */
function sessionCookie(setCookie: string[]): string {
  return setCookie
    .map((c) => c.split(';')[0])
    .filter((c) => c.startsWith('access_token=') || c.startsWith('refresh_token='))
    .join('; ');
}

/**
 * A row written the way the demo seeding and any older instance wrote theirs: the hash
 * straight into the column, with no DTO between the password and the database.
 */
async function accountHolding(password: string, extra: { isDemo?: boolean } = {}): Promise<string> {
  const username = nextUsername();
  await prisma.user.create({
    data: {
      email: `${username}@example.test`,
      username,
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      isDemo: extra.isDemo ?? false,
    },
  });
  return username;
}

/**
 * A live reset link for an account, minted the way `requestPasswordReset` mints one:
 * a random token, its sha256 in `resetTokenHash`, an hour of validity. The route it is
 * handed to cannot tell this apart from one the forgot-password screen sent out.
 *
 * It exists because a reset refused for its password is only provable behind a token
 * that is accepted. Since 2026-08-17 a dead link answers 410 before the password is
 * scored, so a fabricated token proves nothing about the password any more.
 */
async function resetTokenFor(username: string): Promise<string> {
  const token = randomBytes(32).toString('hex');
  await prisma.user.update({
    where: { username },
    data: {
      resetTokenHash: createHash('sha256').update(token).digest('hex'),
      resetTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });
  return token;
}

/** Signs in and returns the cookies, failing loudly rather than returning an empty string. */
async function signIn(username: string, password: string): Promise<string> {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'accept-language': 'fr' },
    body: JSON.stringify({ identifier: username, password }),
  });
  expect(`${username}: ${res.status} ${await res.clone().text()}`).toContain(`${username}: 201`);
  return sessionCookie(res.headers.getSetCookie());
}

describe.skipIf(!LIVE_DB_URL)('a password policy that locks nobody out', () => {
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

  it('signs the demonstration account in on its four-character password', async () => {
    expect(DEMO_PASSWORD.length).toBeLessThan(PASSWORD_MIN_LENGTH);
    const username = await accountHolding(DEMO_PASSWORD, { isDemo: true });
    expect(await signIn(username, DEMO_PASSWORD)).toContain('access_token=');
  }, 30_000);

  it('signs in an account made under the older ten-character rule', async () => {
    expect(LEGACY_PASSWORD.length).toBeLessThan(PASSWORD_MIN_LENGTH);
    const username = await accountHolding(LEGACY_PASSWORD);
    expect(await signIn(username, LEGACY_PASSWORD)).toContain('access_token=');
  }, 30_000);

  /**
   * The refusal a short password still earns on sign-in is the wrong-credentials one,
   * and never a word about length: a length refusal here would mean the floor had
   * reached the verification route.
   */
  it('refuses a wrong short password as wrong, not as too short', async () => {
    const username = await accountHolding(LEGACY_PASSWORD);
    const res = await post('/auth/login', { identifier: username, password: 'court' });
    expect(res.status).toBe(401);
    expect(JSON.stringify(res.body)).not.toMatch(/caractères|characters/);
  }, 30_000);

  it('refuses to create an account under the minimum, and accepts one at it', async () => {
    const short = await post('/auth/register', {
      email: `${nextUsername()}@example.test`,
      username: nextUsername(),
      password: LEGACY_PASSWORD,
    });
    expect(short.status).toBe(400);
    expect(JSON.stringify(short.body)).toContain(String(PASSWORD_MIN_LENGTH));

    const username = nextUsername();
    const ok = await post('/auth/register', {
      email: `${username}@example.test`,
      username,
      password: CONFORMING_PASSWORD,
    });
    expect(`${ok.status} ${JSON.stringify(ok.body)}`).toContain('201');
  }, 30_000);

  /**
   * The older account can sign in and cannot stay on its old password if it changes it:
   * the floor applies to the choice and not to the proof, which is the whole distinction
   * this file exists to hold. The current password goes up as it is, ten characters and
   * under the minimum, and is not what gets refused.
   */
  it('lets an older account change its password, upward only', async () => {
    const username = await accountHolding(LEGACY_PASSWORD);
    const cookie = await signIn(username, LEGACY_PASSWORD);

    const sideways = await post(
      '/auth/password',
      { currentPassword: LEGACY_PASSWORD, newPassword: 'dix-carac1' },
      cookie,
    );
    expect(sideways.status).toBe(400);
    expect(JSON.stringify(sideways.body)).toContain(String(PASSWORD_MIN_LENGTH));

    const upward = await post(
      '/auth/password',
      { currentPassword: LEGACY_PASSWORD, newPassword: CONFORMING_PASSWORD },
      cookie,
    );
    expect(`${upward.status} ${JSON.stringify(upward.body)}`).toContain('201');
    expect(await signIn(username, CONFORMING_PASSWORD)).toContain('access_token=');
  }, 60_000);

  /**
   * The reset form is the third place a password is chosen, and the one a locked-out
   * reader reaches for. The length rule lives on the DTO, so the global validation pipe
   * refuses a short password before the handler runs and before the token is looked at:
   * a fabricated token is enough here, and the refusal still names the minimum. The
   * strength estimate is the one that sits behind the token, and the test above proves
   * it behind a real link.
   */
  it('refuses a password under the minimum on the reset form', async () => {
    const res = await post('/auth/reset-password', {
      token: 'whatever-this-is-never-read',
      password: LEGACY_PASSWORD,
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(String(PASSWORD_MIN_LENGTH));
  }, 30_000);

  /**
   * The strength check, over HTTP, on all three routes where a password is chosen, and on
   * none of the routes where one is only proved.
   *
   * A unit test scores a string; this proves the check is actually wired into each
   * handler, in the right order, and that its sentence reaches the reader through the
   * real validation pipe and error filter. Each password here is long enough to clear the
   * length rule, so a refusal can only come from the estimate.
   */
  it('refuses a guessable password on every route where one is chosen', async () => {
    const username = nextUsername();

    const signUp = await post('/auth/register', {
      email: `${username}@example.test`,
      username,
      password: 'motdepasse1234!',
    });
    expect(`sign-up: ${signUp.status}`).toBe('sign-up: 400');
    expect(JSON.stringify(signUp.body)).toContain('motdepasse');

    // Behind a token the route accepts, so that what comes back is a refusal about the
    // password and not the 410 a dead link now earns.
    const resetting = await accountHolding(LEGACY_PASSWORD);
    const link = await resetTokenFor(resetting);
    const reset = await post('/auth/reset-password', {
      token: link,
      password: 'motdepassemotdepasse',
    });
    expect(`reset: ${reset.status}`).toBe('reset: 400');
    expect(JSON.stringify(reset.body)).toContain('motdepasse');
    // And the link outlives its own refusal, which is the whole point of separating the
    // two answers: the reader picks another password on the screen they are already on.
    const second = await post('/auth/reset-password', {
      token: link,
      password: CONFORMING_PASSWORD,
    });
    expect(`second attempt: ${second.status}`).toBe('second attempt: 201');
    expect(await signIn(resetting, CONFORMING_PASSWORD)).toContain('access_token=');

    const owner = await accountHolding(LEGACY_PASSWORD);
    const cookie = await signIn(owner, LEGACY_PASSWORD);
    const change = await post(
      '/auth/password',
      { currentPassword: LEGACY_PASSWORD, newPassword: 'azertyuiopqsdfgh' },
      cookie,
    );
    expect(`change: ${change.status}`).toBe('change: 400');
    expect(JSON.stringify(change.body)).toContain('azertyuiop');
  }, 60_000);

  /**
   * The order the refusals come in.
   *
   * It was a confidentiality property until 2026-08-17: the strength sentence quoted
   * pieces of the account's own identity back, so it could not be reachable by somebody
   * who had not proved they were the account. It quotes nothing of the sort any more, and
   * the order is held for the reason that outlived that one — the estimate is the
   * expensive thing on the route, and an unauthenticated caller must not be able to spend
   * it. On the change card the current password comes first; on the reset form the token
   * does, and the reader's own password never comes back in the answer either way.
   */
  it('proves who is asking before spending the estimate on their guess', async () => {
    const owner = await accountHolding(LEGACY_PASSWORD);
    const cookie = await signIn(owner, LEGACY_PASSWORD);
    const wrongCurrent = await post(
      '/auth/password',
      { currentPassword: 'not-the-current-one', newPassword: `${owner}${owner}${owner}` },
      cookie,
    );
    expect(`${wrongCurrent.status}`).toBe('401');
    expect(JSON.stringify(wrongCurrent.body)).not.toContain(owner);

    // 410 and not 400, so the reset screen can tell a dead link from a refused password
    // and stop showing "ask for a new link" to somebody whose link is fine.
    const badToken = await post('/auth/reset-password', {
      token: 'not-a-token',
      password: 'motdepassemotdepasse',
    });
    expect(`${badToken.status}`).toBe('410');
    expect(JSON.stringify(badToken.body)).not.toContain('motdepasse');
  }, 60_000);

  /**
   * The four things that stopped being refusals on 2026-08-17, proved through the real
   * pipeline rather than against the scorer: an account is created on a password that is
   * the reader's own username, twelve characters long, and it signs in afterwards.
   *
   * This is the shape a unit test cannot reach. The identity is the one being created in
   * the same request, so the release has to hold in the handler and not merely in the
   * function it calls.
   */
  it('creates an account on a twelve-character password holding its own username', async () => {
    const username = nextUsername();
    const password = `${username}-quai-1867`.slice(0, 13);
    expect(password.length).toBeGreaterThanOrEqual(PASSWORD_MIN_LENGTH);
    // Held explicitly rather than assumed: a longer generated username would push itself
    // out of the slice and quietly turn this into a test of nothing.
    expect(password).toContain(username);

    const res = await post('/auth/register', {
      email: `${username}@example.test`,
      username,
      password,
    });
    expect(`${res.status} ${JSON.stringify(res.body)}`).toContain('201');
    expect(await signIn(username, password)).toContain('access_token=');
  }, 60_000);

  /**
   * The one-click demonstration route takes no password at all, so nothing the policy
   * says can reach it. Asserted anyway: it is the button the demo account is actually
   * entered through, and "the seeding still works" means this returning a session.
   */
  it('opens the one-click demonstration session, which carries no password', async () => {
    await accountHolding(DEMO_PASSWORD, { isDemo: true });
    const res = await fetch(`${base}/api/auth/demo`, {
      method: 'POST',
      headers: { 'accept-language': 'fr' },
    });
    expect(`${res.status} ${await res.clone().text()}`).toContain('201');
    expect(sessionCookie(res.headers.getSetCookie())).toContain('access_token=');
  }, 30_000);
});
