import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { Controller, ForbiddenException, Get, Post, type ExecutionContext } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { API_KEY_SCOPES } from '@badlen/shared';
import { ReadOnlyGuard } from './read-only.guard';
import { JwtAuthGuard } from './jwt-auth.guard';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { ApiKeyGuard } from '../api-keys/api-key.guard';
import { PublicApiController } from '../api-keys/public-api.controller';
import { AccountsService } from '../accounts/accounts.service';
import { ValuationService } from '../accounts/valuation.service';
import { InsightsService } from '../insights/insights.service';
import { TransactionsService } from '../transactions/transactions.service';
import { PositionsService } from '../positions/positions.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { ImportService } from '../import/import.service';
import { localeContext } from '../common/request-locale';
import { msg } from '../common/errors';

/**
 * What the demonstration account may do, route by route.
 *
 * A guard that lets through every path holding `/auth/` reads as "so a visitor can sign
 * out" and in fact opens the whole account: the name, the password (asked for the current
 * one, and the sign-in screen prints `demo` / `demo`), the sessions of the other visitors,
 * the second factor, the preferences. Any of those is enough to lock a public
 * demonstration for everyone, permanently.
 *
 * So this file names each of them and expects a refusal, and it names the routes that
 * must keep working beside them, because a guard that also blocks signing out or a real
 * reader's own settings is not a fix. The last case is the one that keeps the direction
 * of the default: a route nobody has thought of yet, under `/auth/`, is refused.
 */

/** A demo visitor, a real reader, and nobody. */
const DEMO = 'demo-user';
const READER = 'real-user';

const prisma = {
  user: {
    findUnique: ({ where }: { where: { id: string } }) =>
      Promise.resolve({ isDemo: where.id === DEMO }),
  },
  // The session the access token names, which `JwtAuthGuard` resolves before anything
  // here is reached. Live for whoever holds it: what this file is about is the demo
  // account, not revocation.
  refreshToken: {
    findUnique: ({ where }: { where: { id: string } }) =>
      Promise.resolve({
        userId: where.id,
        revokedAt: null,
        expiresAt: new Date(Date.now() + 86_400_000),
      }),
  },
};

/** The request as Express hands it over: the global `api` prefix is on the path. */
function context(method: string, path: string, userId?: string): ExecutionContext {
  const req = { method, path: `/api${path}`, ...(userId ? { user: { id: userId } } : {}) };
  return { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
}

function guard(localCopy = false): ReadOnlyGuard {
  return new ReadOnlyGuard(prisma as never, { get: () => localCopy } as never);
}

/** Every mutation the demonstration must not be able to perform on its own account. */
const CLOSED: [string, string, string][] = [
  ['renaming the shared account, for every visitor after them', 'PATCH', '/auth/me'],
  ['changing its preferences, which outlive the visit', 'PATCH', '/auth/me/preferences'],
  ['changing its password, which is public, and locking everyone out', 'POST', '/auth/password'],
  ['signing the other visitors out', 'POST', '/auth/sessions/revoke-others'],
  ['revoking one session by id', 'DELETE', '/auth/sessions/sess-1'],
  ['starting a second factor on it', 'POST', '/auth/2fa/setup'],
  ['turning that second factor on, which locks it too', 'POST', '/auth/2fa/enable'],
  ['turning it off again', 'POST', '/auth/2fa/disable'],
  ['rolling the recovery codes', 'POST', '/auth/2fa/recovery-codes'],
  ['deleting the account itself', 'DELETE', '/auth/me'],
  // The neighbours of the one route below that had to be opened: the export reads and
  // was refused for its verb alone, and these two are the writes it sits beside.
  ['restoring a file over the shared account', 'POST', '/data/import'],
  ['erasing the seeded portfolio everyone came to look at', 'DELETE', '/data/financial'],
];

describe('the demonstration account, on the routes that would change it', () => {
  for (const [what, method, path] of CLOSED) {
    it(`refuses ${what} (${method} ${path})`, async () => {
      await expect(guard().canActivate(context(method, path, DEMO))).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it(`still lets a real reader do it (${method} ${path})`, async () => {
      await expect(guard().canActivate(context(method, path, READER))).resolves.toBe(true);
    });
  }

  it('refuses a route added under /auth/ that nobody has allowed', async () => {
    // The point of the allow list: the default for anything new is a refusal.
    await expect(
      guard().canActivate(context('POST', '/auth/quelque-chose-de-nouveau', DEMO)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses everything else it refused before', async () => {
    await expect(guard().canActivate(context('POST', '/accounts', DEMO))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('explains itself, in both languages', async () => {
    // A visitor who tried to rename the account reads a sentence, not a guard's name.
    const refusal = await guard()
      .canActivate(context('PATCH', '/auth/me', DEMO))
      .then(() => null)
      .catch((e: unknown) => e as ForbiddenException);
    expect(refusal?.message).toBe(msg('auth.demoReadOnly'));
    expect(msg('auth.demoReadOnly', 'fr')).toContain('lecture seule');
    expect(msg('auth.demoReadOnly', 'en')).toContain('read-only');
  });
});

describe('the in-browser demonstration, whose database is the visitor’s own tab', () => {
  it.each(CLOSED)('lets it write: %s (%s %s)', async (_what, method, path) => {
    await expect(guard(true).canActivate(context(method, path, DEMO))).resolves.toBe(true);
  });
});

describe('what the demonstration keeps', () => {
  it('signs out', async () => {
    await expect(guard().canActivate(context('POST', '/auth/logout', DEMO))).resolves.toBe(true);
  });

  it('signs out through a trailing slash too, since Express routes that there', async () => {
    await expect(guard().canActivate(context('POST', '/auth/logout/', DEMO))).resolves.toBe(true);
  });

  it.each([
    ['GET', '/auth/me'],
    ['GET', '/auth/config'],
    ['GET', '/auth/sessions'],
    ['GET', '/auth/2fa/status'],
    ['GET', '/accounts'],
    // The export's own safe twin, which has never been refused: it is what makes the
    // POST beside it a matter of the verb rather than of the data.
    ['GET', '/data/export'],
  ])('reads: %s %s', async (method, path) => {
    await expect(guard().canActivate(context(method, path, DEMO))).resolves.toBe(true);
  });

  /**
   * Takes the export, which is a read wearing a POST.
   *
   * The reproduction this pins: a visitor lands on Settings > Data, presses "Exporter
   * mes données", and reads the read-only refusal on a screen that had just offered them
   * a file. `data_exported` is a tier-4 criterion, its nudge points at that very button,
   * and it therefore stayed grey however long the visitor stayed. The button was a GET
   * until the passphrase moved into a body, and nothing about the demonstration was
   * meant to change that day.
   *
   * The route writes nothing: it reads rows and answers them, and its one write asks
   * `isDemo` itself and returns. So this is not a hole opened in the guard, it is the
   * guard being told that a verb is not an effect.
   */
  it('takes the export, which reads and writes nothing', async () => {
    await expect(guard().canActivate(context('POST', '/data/export', DEMO))).resolves.toBe(true);
  });

  it('takes it through a trailing slash and a shouted method too', async () => {
    await expect(guard().canActivate(context('POST', '/data/export/', DEMO))).resolves.toBe(true);
    await expect(guard().canActivate(context('post', '/DATA/Export', DEMO))).resolves.toBe(true);
  });

  it.each([
    ['POST', '/auth/demo'],
    ['POST', '/auth/refresh'],
    ['POST', '/auth/login'],
  ])('signs in and renews: %s %s', async (method, path) => {
    // Public routes: no session, so no account to judge.
    await expect(guard().canActivate(context(method, path))).resolves.toBe(true);
  });
});

/**
 * The same guard, asked of a running application, because the order of the guards is
 * the half a hand-built context cannot see.
 *
 * Every case above hands `canActivate` a request object with `user` already on it,
 * which is the one thing Nest does not guarantee. Nest runs every global guard before
 * any controller-scoped one, and the five /v1 writes are `@Public()`: nothing had set
 * `req.user` by the time the global ReadOnlyGuard looked, so it took the `!userId`
 * branch, answered "public route, nothing to protect", and ApiKeyGuard set the user
 * from the bearer key afterwards. Measured on an `isDemo` account holding a key:
 * `POST /api/accounts` answered 403 and `POST /api/v1/accounts` answered 201, on the
 * same account, in the same minute. Nothing in this file could fail on that.
 *
 * So the application below is the real arrangement: the two global guards in the order
 * `app.module.ts` declares them (pinned, further down, off that module's own metadata),
 * the real `PublicApiController` with its own `@UseGuards`, and one ordinary
 * session-authenticated route standing in for the session surface, whose route-by-route
 * refusals the cases above already hold. The stand-ins are the services behind the
 * handlers: what is under test is which requests reach them.
 *
 * Three senses have to hold at once, and the third is the one a fix like this breaks
 * without anybody noticing: a demonstration is refused by session, a demonstration
 * holding a key is refused by bearer, and an ordinary key holder is refused nothing.
 */

@Controller('session-probe')
class SessionProbeController {
  @Post()
  write() {
    return { reached: 'session' };
  }

  @Get()
  read() {
    return { reached: 'session' };
  }
}

/** The five /v1 requests that write, and the one read kept beside them. */
const V1_WRITES: [string, string, unknown][] = [
  ['POST', '/api/v1/accounts', { name: 'Livret', type: 'livret' }],
  ['POST', '/api/v1/import', { accountId: 'a-1', transactions: [] }],
  ['POST', '/api/v1/import/reconcile', { accountId: 'a-1', transactions: [] }],
  ['POST', '/api/v1/accounts/a-1/balance', { balance: '10.00' }],
  ['POST', '/api/v1/accounts/a-1/holdings', { isin: 'FR0000000000', quantity: '1' }],
];

/** A bearer key per reader, carrying every scope so no 403 can come from a scope. */
const KEYS: Record<string, string> = { sk_demo: DEMO, sk_reader: READER };

let app: NestExpressApplication;
let base: string;

beforeAll(async () => {
  const stub = () => Promise.resolve({ ok: true });
  const valuation = { computeForUser: () => Promise.resolve({ netWorth: 0, pricing: {} }) };
  const livePrisma = {
    ...prisma,
    priceHistory: { findMany: () => Promise.resolve([]) },
  };
  const moduleRef = await Test.createTestingModule({
    controllers: [PublicApiController, SessionProbeController],
    providers: [
      // The two global guards, in the order app.module.ts declares them. The throttler
      // is the first of the three there and is left out: it decides nothing here.
      { provide: APP_GUARD, useClass: JwtAuthGuard },
      { provide: APP_GUARD, useClass: ReadOnlyGuard },
      { provide: ConfigService, useValue: { get: () => false } },
      // The session token is the reader's own id, so a request says who it is, and it
      // names a session of that same id so the guard's lookup above answers live.
      {
        provide: JwtService,
        useValue: { verifyAsync: (t: string) => Promise.resolve({ sub: t, sid: t }) },
      },
      {
        provide: ApiKeysService,
        useValue: {
          verify: (token: string) =>
            Promise.resolve(
              KEYS[token] ? { userId: KEYS[token], scopes: [...API_KEY_SCOPES] } : null,
            ),
        },
      },
      { provide: PrismaService, useValue: livePrisma },
      { provide: AccountsService, useValue: { create: stub, addBalance: stub, addHolding: stub } },
      { provide: ImportService, useValue: { importCanonical: stub, reconcile: stub } },
      { provide: ValuationService, useValue: valuation },
      { provide: InsightsService, useValue: { build: stub } },
      { provide: TransactionsService, useValue: { list: stub } },
      { provide: PositionsService, useValue: { computeForUser: stub } },
      { provide: AnalyticsService, useValue: { performance: stub, build: stub } },
    ],
  }).compile();

  app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  // Same order as main.ts, so a guard that throws does it inside a resolved locale.
  app.use(localeContext());
  app.setGlobalPrefix('api');
  await app.listen(0);
  base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;
});

afterAll(async () => {
  await app.close();
});

/** Fires one request, by bearer key or by session token, and reads back the status. */
async function call(
  method: string,
  path: string,
  auth: string,
  body?: unknown,
): Promise<{ status: number; message?: string }> {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = (await res.json().catch(() => ({}))) as { message?: string };
  return { status: res.status, message: payload.message };
}

describe('the demonstration account, on a running application', () => {
  it('is still refused on the session surface', async () => {
    const res = await call('POST', '/api/session-probe', DEMO);
    expect(res.status).toBe(403);
    expect(res.message).toBe(msg('auth.demoReadOnly'));
  });

  it('still reads on the session surface', async () => {
    expect((await call('GET', '/api/session-probe', DEMO)).status).toBe(200);
  });

  for (const [method, path, body] of V1_WRITES) {
    it(`is refused by bearer key on ${method} ${path}`, async () => {
      const res = await call(method, path, 'sk_demo', body);
      expect(res.status).toBe(403);
      expect(res.message).toBe(msg('auth.demoReadOnly'));
    });
  }

  it('still reads by bearer key, since a read changes nothing', async () => {
    expect((await call('GET', '/api/v1/net-worth', 'sk_demo')).status).toBe(200);
  });
});

describe('an ordinary reader holding a key is not in the way of this', () => {
  it.each(V1_WRITES)('writes by bearer key: %s %s', async (method, path, body) => {
    // The case a fix to the above breaks silently: the guard now runs on every /v1
    // write, so a key holder who is not the demonstration has to come through it.
    const res = await call(method, path, 'sk_reader', body);
    expect(res.status).toBe(201);
  });

  it('writes on the session surface too', async () => {
    expect((await call('POST', '/api/session-probe', READER)).status).toBe(201);
  });

  it('is refused for the one reason that is left: no key at all', async () => {
    expect((await call('POST', '/api/v1/accounts', 'sk_nothing', {})).status).toBe(401);
  });
});

describe('the guard order the two refusals above rest on', () => {
  it('is declared globally after the authenticator, as app.module.ts has it', () => {
    const providers = Reflect.getMetadata('providers', AppModule) as Array<{
      provide?: unknown;
      useClass?: unknown;
    }>;
    const globals = providers.filter((p) => p?.provide === APP_GUARD).map((p) => p.useClass);
    expect(globals).toContain(ReadOnlyGuard);
    expect(globals.indexOf(ReadOnlyGuard)).toBeGreaterThan(globals.indexOf(JwtAuthGuard));
  });

  it('and again on the /v1 controller, after the guard that resolves the key', () => {
    // Nest runs the global pass first, where a @Public() route carries no user at all.
    // This second declaration is the only place this guard can see a key's owner, and
    // it has to come after ApiKeyGuard: before it, req.user is still unset.
    const guards = Reflect.getMetadata(GUARDS_METADATA, PublicApiController) as unknown[];
    expect(guards).toEqual([ApiKeyGuard, ReadOnlyGuard]);
  });
});
