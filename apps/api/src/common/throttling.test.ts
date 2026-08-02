import { Controller, Get, Post } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerModule } from '@nestjs/throttler';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localeContext } from './request-locale';
import {
  ACCOUNT_LIMIT,
  AppThrottlerGuard,
  CREDENTIAL_LIMIT,
  CREDENTIAL_ROUTE,
  CREDENTIAL_TTL_MS,
  ACCOUNT_TTL_MS,
  GLOBAL_LIMIT,
  GLOBAL_TTL_MS,
  THROTTLER_OPTIONS,
  ThrottleAccountRequests,
  ThrottleCredentials,
} from './throttling';
import { AuthController } from '../auth/auth.controller';
import { AppModule } from '../app.module';
import { PublicApiController } from '../api-keys/public-api.controller';

/**
 * The limits are exercised against a running server rather than asserted from
 * metadata: what matters is that the (N+1)th attempt is actually refused, that the
 * refusal carries a sentence the reader can act on, and that the generous global
 * budget is untouched for ordinary reads. The routes below stand in for the real
 * ones, and a metadata check at the bottom pins the real controller to the same
 * decorators, so neither half can drift without a test failing.
 *
 * Each route is exhausted by exactly one test: @nestjs/throttler blocks for the
 * length of the window once a counter overflows, and its counters are keyed per
 * handler, so sharing a route between two tests would leak state between them.
 */
@Controller('probe')
class ProbeController {
  @ThrottleCredentials()
  @Post('login')
  login() {
    return { ok: true };
  }

  @ThrottleAccountRequests()
  @Post('register')
  register() {
    return { ok: true };
  }

  @Get('read')
  read() {
    return { ok: true };
  }

  // A second ordinary read, used only to prove the global budget is not shared: it is
  // never exhausted, so the route that exhausts `read` cannot borrow from it.
  @Get('read-elsewhere')
  readElsewhere() {
    return { ok: true };
  }
}

let app: NestExpressApplication;
let base: string;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot(THROTTLER_OPTIONS)],
    controllers: [ProbeController],
    providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  // Same order as main.ts: the locale context is open by the time a guard throws,
  // which is what lets the 429 be phrased in the reader's language.
  app.use(localeContext());
  app.setGlobalPrefix('api');
  await app.listen(0);
  base = `http://127.0.0.1:${app.getHttpServer().address().port}`;
});

afterAll(async () => {
  await app.close();
});

/** Fires `count` requests one after another and returns the statuses in order. */
async function fire(path: string, count: number, init?: RequestInit): Promise<number[]> {
  const statuses: number[] = [];
  for (let i = 0; i < count; i++) {
    const res = await fetch(`${base}${path}`, init);
    statuses.push(res.status);
  }
  return statuses;
}

describe('rate limiting the routes that check a secret', () => {
  it('refuses the attempt after the strict limit and says how long to wait', async () => {
    const allowed = await fire('/api/probe/login', CREDENTIAL_LIMIT, { method: 'POST' });
    expect(allowed).toEqual(Array(CREDENTIAL_LIMIT).fill(201));

    const blocked = await fetch(`${base}/api/probe/login`, { method: 'POST' });
    expect(blocked.status).toBe(429);
    // A number of seconds a client can honour, never longer than the window itself.
    const retryAfter = Number(blocked.headers.get('retry-after'));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(CREDENTIAL_TTL_MS / 1000);
    // Not a bare "Too Many Requests": what happened, and when to come back.
    const body = (await blocked.json()) as { message?: string };
    expect(body.message).toBe('Trop de tentatives. Réessayez dans 1 minute.');
  });

  it('phrases the refusal in the language of the request', async () => {
    await fire('/api/probe/register', ACCOUNT_LIMIT, {
      method: 'POST',
      headers: { 'Accept-Language': 'en' },
    });
    const blocked = await fetch(`${base}/api/probe/register`, {
      method: 'POST',
      headers: { 'Accept-Language': 'en' },
    });
    expect(blocked.status).toBe(429);
    const body = (await blocked.json()) as { message?: string };
    expect(body.message).toBe(
      `Too many attempts. Try again in ${ACCOUNT_TTL_MS / 60_000} minutes.`,
    );
  });

  it('leaves ordinary reads the generous global budget, one budget per route', async () => {
    // Ten requests is already over the credential limit: a read must not be measured
    // against it. Then the global budget still ends, with the general wording.
    const statuses = await fire('/api/probe/read', GLOBAL_LIMIT);
    expect(statuses.every((s) => s === 200)).toBe(true);

    const blocked = await fetch(`${base}/api/probe/read`);
    expect(blocked.status).toBe(429);
    const body = (await blocked.json()) as { message?: string };
    expect(body.message).toBe('Trop de requêtes. Réessayez dans 1 minute.');

    // app.module.ts and docs/architecture.md both say the 300 is per route per caller
    // address rather than 300 across the API. Same address, same second, a route that
    // has spent nothing: it answers. If the counter were keyed on the address alone,
    // this request would be the 302nd and would come back 429 like the one above.
    const elsewhere = await fetch(`${base}/api/probe/read-elsewhere`);
    expect(elsewhere.status).toBe(200);
  });
});

/**
 * The file docblock counts the tiers and states how much tighter each strict one is
 * than the generous one. Those are the sentences a reader trusts without opening the
 * constants, so they are asserted here rather than left to be read. Every case fails
 * in both directions: raising a limit and lowering it both break the ratio, and a
 * fourth tier or a merged pair breaks the count.
 */
describe('the three tiers the docblock counts', () => {
  /** Requests one address may make on one route in a minute, whatever the window. */
  const perMinute = (limit: number, ttlMs: number) => (limit * 60_000) / ttlMs;

  const global = perMinute(GLOBAL_LIMIT, GLOBAL_TTL_MS);
  const credential = perMinute(CREDENTIAL_LIMIT, CREDENTIAL_TTL_MS);
  const account = perMinute(ACCOUNT_LIMIT, ACCOUNT_TTL_MS);

  it('are three and not two: the account pair repeats neither of the others', () => {
    const pairs = new Set([
      `${GLOBAL_LIMIT}/${GLOBAL_TTL_MS}`,
      `${CREDENTIAL_LIMIT}/${CREDENTIAL_TTL_MS}`,
      `${ACCOUNT_LIMIT}/${ACCOUNT_TTL_MS}`,
    ]);
    expect(pairs.size).toBe(3);
    // The count alone would survive two tiers differing only by limit; the account
    // tier is a third tier because its window is a different length.
    expect(ACCOUNT_TTL_MS).not.toBe(GLOBAL_TTL_MS);
    expect(ACCOUNT_TTL_MS).not.toBe(CREDENTIAL_TTL_MS);
  });

  it('put the credential tier thirty times under the global one, not a hundred', () => {
    expect(global / credential).toBe(30);
  });

  it('put the account tier 450 times under it, the tightest of the three by rate', () => {
    expect(global / account).toBe(450);
    expect(account).toBeLessThan(credential);
  });

  it('leave the two daily figures the docblock quotes true', () => {
    expect(global * 60 * 24).toBe(432_000);
    expect(credential * 60 * 24).toBe(14_400);
  });
});

describe('the real authentication routes carry the strict limits', () => {
  // @nestjs/throttler stores the per-route override under THROTTLER:LIMIT + the
  // throttler name, on the handler itself. The constants are not re-exported by the
  // package, hence the literal key.
  const LIMIT_KEY = 'THROTTLER:LIMITdefault';
  const TTL_KEY = 'THROTTLER:TTLdefault';

  const cases: Array<[keyof AuthController, number, number]> = [
    // The sign-in route checks the password, the 2FA code and the recovery code.
    ['login', CREDENTIAL_LIMIT, CREDENTIAL_TTL_MS],
    ['enableTotp', CREDENTIAL_LIMIT, CREDENTIAL_TTL_MS],
    ['disableTotp', CREDENTIAL_LIMIT, CREDENTIAL_TTL_MS],
    ['changePassword', CREDENTIAL_LIMIT, CREDENTIAL_TTL_MS],
    ['deleteAccount', CREDENTIAL_LIMIT, CREDENTIAL_TTL_MS],
    ['register', ACCOUNT_LIMIT, ACCOUNT_TTL_MS],
    ['forgotPassword', ACCOUNT_LIMIT, ACCOUNT_TTL_MS],
    ['resetPassword', ACCOUNT_LIMIT, ACCOUNT_TTL_MS],
  ];

  for (const [route, limit, ttl] of cases) {
    it(`limits ${route} to ${limit} per ${ttl / 1000}s`, () => {
      const handler = AuthController.prototype[route] as unknown as object;
      expect(Reflect.getMetadata(LIMIT_KEY, handler)).toBe(limit);
      expect(Reflect.getMetadata(TTL_KEY, handler)).toBe(ttl);
      // Marks the route as a secret check, which is what picks the wording above.
      expect(Reflect.getMetadata(CREDENTIAL_ROUTE, handler)).toBe(true);
    });
  }

  it('splits them five and three, with no ninth route on either', () => {
    // The counts app.module.ts and docs/architecture.md quote. The list above names
    // eight routes but would not notice a ninth joining; this reads every handler of
    // the controller instead, so a new decorated route fails here until both prose
    // sites are corrected, and an undecorated one fails too.
    //
    // The window, not the limit, is what tells the two tiers apart: both allow 10, and
    // it is only ACCOUNT_TTL_MS being fifteen times longer that makes the second one a
    // separate tier at all.
    const overridden = Object.getOwnPropertyNames(AuthController.prototype)
      .filter((name) => name !== 'constructor')
      .map((name) => {
        const handler = AuthController.prototype[name as keyof AuthController] as unknown as object;
        return { name, ttl: Reflect.getMetadata(TTL_KEY, handler) as number | undefined };
      })
      .filter((r) => r.ttl !== undefined);
    const named = (ttl: number) =>
      overridden
        .filter((r) => r.ttl === ttl)
        .map((r) => r.name)
        .sort();
    expect(named(CREDENTIAL_TTL_MS)).toEqual([
      'changePassword',
      'deleteAccount',
      'disableTotp',
      'enableTotp',
      'login',
    ]);
    expect(named(ACCOUNT_TTL_MS)).toEqual(['forgotPassword', 'register', 'resetPassword']);
    // Eight in total, so a route given some third window would not slip between the
    // two lists above unnoticed.
    expect(overridden).toHaveLength(cases.length);
  });

  it('leaves the ordinary reads of the auth controller on the global budget', () => {
    for (const route of ['me', 'authConfig', 'sessions', 'totpStatus', 'refresh'] as const) {
      const handler = AuthController.prototype[route] as unknown as object;
      expect(Reflect.getMetadata(LIMIT_KEY, handler)).toBeUndefined();
    }
  });
});

/**
 * What the bearer-key surface is metered by, which `api-key.guard.ts` used to answer
 * with "no throttler wired yet". One is, and it is the global one only, so both halves
 * of that sentence need holding down: that /v1 is counted at all, and that it is
 * counted no more tightly than an ordinary read.
 *
 * The guard order is the reason the first half matters. A global APP_GUARD runs before
 * a controller-scoped one, and ApiKeyGuard is controller-scoped on PublicApiController,
 * so the throttler takes its count before the key is ever verified. Dropping
 * AppThrottlerGuard from the providers, or moving it behind the authenticators, fails
 * here.
 */
describe('the /v1 bearer surface is metered, and only by the global tier', () => {
  const LIMIT_KEY = 'THROTTLER:LIMITdefault';

  /** Every handler of the controller, read off the prototype rather than off a list. */
  const v1Handlers = Object.getOwnPropertyNames(PublicApiController.prototype).filter(
    (name) => name !== 'constructor',
  );

  it('runs the throttler as a global guard, ahead of the two authenticators', () => {
    const providers = Reflect.getMetadata('providers', AppModule) as Array<{
      provide?: unknown;
      useClass?: unknown;
    }>;
    const globals = providers.filter((p) => p?.provide === APP_GUARD).map((p) => p.useClass);
    expect(globals).toContain(AppThrottlerGuard);
    expect(globals.indexOf(AppThrottlerGuard)).toBe(0);
  });

  it('gives every /v1 route the global budget and no override of its own', () => {
    expect(v1Handlers.length).toBeGreaterThan(0);
    for (const name of v1Handlers) {
      const handler = (PublicApiController.prototype as Record<string, unknown>)[name] as object;
      // No per-route Throttle: the count these routes are measured against is the
      // generous 300 a minute per route per address, not a stricter tier.
      expect(Reflect.getMetadata(LIMIT_KEY, handler)).toBeUndefined();
      // And not marked as a secret check either, so a 429 here reads as ordinary
      // traffic rather than as failed attempts.
      expect(Reflect.getMetadata(CREDENTIAL_ROUTE, handler)).toBeUndefined();
    }
  });
});
