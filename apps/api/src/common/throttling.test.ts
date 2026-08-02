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

  it('leaves ordinary reads the generous global budget', async () => {
    // Ten requests is already over the credential limit: a read must not be measured
    // against it. Then the global budget still ends, with the general wording.
    const statuses = await fire('/api/probe/read', GLOBAL_LIMIT);
    expect(statuses.every((s) => s === 200)).toBe(true);

    const blocked = await fetch(`${base}/api/probe/read`);
    expect(blocked.status).toBe(429);
    const body = (await blocked.json()) as { message?: string };
    expect(body.message).toBe('Trop de requêtes. Réessayez dans 1 minute.');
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

  it('leaves the ordinary reads of the auth controller on the global budget', () => {
    for (const route of ['me', 'authConfig', 'sessions', 'totpStatus', 'refresh'] as const) {
      const handler = AuthController.prototype[route] as unknown as object;
      expect(Reflect.getMetadata(LIMIT_KEY, handler)).toBeUndefined();
    }
  });
});
