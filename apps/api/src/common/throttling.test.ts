import { randomBytes } from 'node:crypto';
import { Controller, Get, Logger, Post } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Throttle, ThrottlerModule } from '@nestjs/throttler';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { BlockList } from 'node:net';
import ts from 'typescript';
import { sources } from './sources';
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
  trustedForwardedIp,
} from './throttling';
import { validateEnv } from '../config/configuration';
import { AuthController } from '../auth/auth.controller';
import { HandOverController } from '../hand-over/hand-over.controller';
import { AppModule } from '../app.module';
import { PublicApiController } from '../api-keys/public-api.controller';

/** The port `listen(0)` settled on, which is how these cases reach the app over HTTP. */
function listeningPort(app: NestExpressApplication): number {
  const address = app.getHttpServer().address();
  if (address === null || typeof address === 'string')
    throw new Error('the app is not on a TCP port');
  return address.port;
}

/**
 * Every real tier is a minute or a quarter of an hour wide, so the renewal all three
 * depend on cannot be observed on them. This route carries the same mechanism on a
 * window a test can wait out, and nothing else uses it.
 */
const RENEWAL_TTL_MS = 500;
const RENEWAL_LIMIT = 2;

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

  // Exhausted by the test that shows what an instance with no proxy declared does with
  // an X-Forwarded-For: nothing.
  @ThrottleCredentials()
  @Post('household')
  household() {
    return { ok: true };
  }

  // The one route whose window a test can sit through, see RENEWAL_TTL_MS.
  @Throttle({ default: { limit: RENEWAL_LIMIT, ttl: RENEWAL_TTL_MS } })
  @Get('renewal')
  renewal() {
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
  base = `http://127.0.0.1:${listeningPort(app)}`;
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

    // app.module.ts and docs/src/content/docs/contributing/architecture.md both say
    // the 300 is per route per caller address rather than 300 across the API. Same
    // address, same second, a route that has spent nothing: it answers. If the counter
    // were keyed on the address alone, this request would be the 302nd and would come
    // back 429 like the one above.
    const elsewhere = await fetch(`${base}/api/probe/read-elsewhere`);
    expect(elsewhere.status).toBe(200);
  });
});

/** Resolves at `deadline`, or straight away when it has already passed. */
function at(deadline: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, deadline - Date.now())));
}

/**
 * What every tier above rests on and no other case here observes: the budget is spent
 * for the length of a window and then given back. @nestjs/throttler counts the hits
 * itself, and how it expires them is its own business, which changes between releases;
 * what a reader of this file is owed is that both halves still hold.
 */
describe('the window a spent budget is given back on', () => {
  it('refuses for the whole of it, and answers again once it has passed', async () => {
    const allowed = await fire('/api/probe/renewal', RENEWAL_LIMIT);
    expect(allowed).toEqual(Array(RENEWAL_LIMIT).fill(200));

    const spentAt = Date.now();
    const blocked = await fetch(`${base}/api/probe/renewal`);
    expect(blocked.status).toBe(429);

    // Halfway through: a counter that forgot its hits early would answer here, and
    // the ceiling an attacker faces would be twice what the constants above say.
    await at(spentAt + RENEWAL_TTL_MS / 2);
    const tooEarly = await fetch(`${base}/api/probe/renewal`);
    expect(tooEarly.status).toBe(429);

    // Past it: a counter that never forgot them would lock the reader out for good.
    await at(spentAt + RENEWAL_TTL_MS * 2);
    const renewed = await fetch(`${base}/api/probe/renewal`);
    expect(renewed.status).toBe(200);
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
    // A fresh set of recovery codes is itself a second-factor proof, so the route that
    // mints one checks a code like the five above.
    ['regenerateRecoveryCodes', CREDENTIAL_LIMIT, CREDENTIAL_TTL_MS],
    // A new email address is asked for with the password and the second factor.
    ['updateProfile', CREDENTIAL_LIMIT, CREDENTIAL_TTL_MS],
    ['register', ACCOUNT_LIMIT, ACCOUNT_TTL_MS],
    ['forgotPassword', ACCOUNT_LIMIT, ACCOUNT_TTL_MS],
    ['resetPassword', ACCOUNT_LIMIT, ACCOUNT_TTL_MS],
    // Spends a mailed token, like the reset.
    ['confirmEmail', ACCOUNT_LIMIT, ACCOUNT_TTL_MS],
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

  it('splits them seven and four, with no twelfth route on either', () => {
    // The counts app.module.ts and the architecture page of the documentation site
    // (docs/src/content/docs/contributing/architecture.md, and its French twin)
    // quote. The list above names eleven routes but would not notice a twelfth joining;
    // this reads every handler of the controller instead, so a new decorated route
    // fails here until the prose sites are corrected, and an undecorated one fails too.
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
      'regenerateRecoveryCodes',
      'updateProfile',
    ]);
    expect(named(ACCOUNT_TTL_MS)).toEqual([
      'confirmEmail',
      'forgotPassword',
      'register',
      'resetPassword',
    ]);
    // Eleven in total, so a route given some third window would not slip between the
    // two lists above unnoticed.
    expect(overridden).toHaveLength(cases.length);
  });

  /**
   * Reached from any controller, not only this one: `DELETE /data/financial` checked the
   * password and the code at the global rate, thirty times what the sign-in allows. So
   * the service methods that check a secret are found in the sources, and every handler
   * that calls one has to carry a strict tier.
   */
  it('puts every handler that reaches a secret check on a strict tier', () => {
    const methods = (pick: (file: string) => boolean) =>
      sources(pick).flatMap(({ file, text }) => {
        const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
        return source.statements.filter(ts.isClassDeclaration).flatMap((c) =>
          c.members.filter(ts.isMethodDeclaration).map((m) => ({
            name: `${file}:${m.name.getText(source)}`,
            method: m.name.getText(source),
            body: m.body?.getText(source) ?? '',
            strict: (ts.getDecorators(m) ?? []).some((d) =>
              /^Throttle(Credentials|AccountRequests)\(\)$/.test(d.expression.getText(source)),
            ),
          })),
        );
      });
    const services = methods((f) => f.endsWith('.service.ts'));
    const checks = services
      .filter((m) => /argon2\.verify\(|requireSecondFactor\(|consumeRecoveryCode\(/.test(m.body))
      .map((m) => m.method);
    // And whatever reaches one through a helper of its own class, such as the relay's provedBy.
    for (let grew = true; grew;) {
      const via = services.filter(
        (m) => !checks.includes(m.method) && checks.some((c) => m.body.includes(`this.${c}(`)),
      );
      checks.push(...via.map((m) => m.method));
      grew = via.length > 0;
    }
    expect(checks).toEqual(
      expect.arrayContaining(['wipeFinancialData', 'updateProfile', 'setUp', 'openingCode']),
    );
    const unguarded = methods((f) => f.endsWith('.controller.ts'))
      .filter((h) => !h.strict && checks.some((name) => h.body.includes(`.${name}(`)))
      .map((h) => h.name);
    expect(unguarded).toEqual([]);
  });

  it('holds the letter, laid out on the one event loop, to the secret-check rate', () => {
    const handler = HandOverController.prototype.letter as unknown as object;
    expect(Reflect.getMetadata(LIMIT_KEY, handler)).toBe(CREDENTIAL_LIMIT);
    expect(Reflect.getMetadata(TTL_KEY, handler)).toBe(CREDENTIAL_TTL_MS);
  });

  it('leaves the ordinary reads of the auth controller on the global budget', () => {
    for (const route of ['me', 'authConfig', 'sessions', 'totpStatus', 'refresh'] as const) {
      const handler = AuthController.prototype[route] as unknown as object;
      expect(Reflect.getMetadata(LIMIT_KEY, handler)).toBeUndefined();
    }
  });
});

/**
 * What the bearer-key surface is metered by: the global throttler and nothing else. Two
 * halves need holding down, that /v1 is counted at all, and that it is counted no more
 * tightly than an ordinary read.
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
      const handler = (PublicApiController.prototype as unknown as Record<string, unknown>)[
        name
      ] as object;
      // No per-route Throttle: the count these routes are measured against is the
      // generous 300 a minute per route per address, not a stricter tier.
      expect(Reflect.getMetadata(LIMIT_KEY, handler)).toBeUndefined();
      // And not marked as a secret check either, so a 429 here reads as ordinary
      // traffic rather than as failed attempts.
      expect(Reflect.getMetadata(CREDENTIAL_ROUTE, handler)).toBeUndefined();
    }
  });
});

/**
 * Which address a budget is charged to, behind a reverse proxy.
 *
 * The reading itself, with no server in the way. What every case is really about is the
 * one in the middle: a client that writes this header itself before the proxy sees it
 * must not end up choosing its own budget, because a budget it chooses is no budget.
 */
/** The inner proxies an operator names in TRUSTED_PROXY_ADDRESSES, for the cases below. */
const PROXIES = (() => {
  const list = new BlockList();
  list.addSubnet('10.1.0.0', 24);
  return list;
})();

describe('the address the count is charged to', () => {
  it('reads the hop the nearest trusted proxy appended, and not the first one', () => {
    // What one nginx produces from a client that sent nothing: its own observation.
    expect(trustedForwardedIp('203.0.113.7', 1)).toBe('203.0.113.7');
    // And from a client that sent an address of its own: the client's value is pushed
    // left, the proxy's observation stays last, so this is the forgery-proof end.
    expect(trustedForwardedIp('9.9.9.9, 203.0.113.7', 1)).toBe('203.0.113.7');
    expect(trustedForwardedIp('9.9.9.9, 8.8.8.8, 203.0.113.7', 1)).toBe('203.0.113.7');
  });

  it('counts hops from that end, so two proxies read one address further left', () => {
    // Client, then the outer proxy appended the client, then the inner one appended the
    // outer. Two declared hops is the client; reading one hop would count the outer proxy.
    expect(trustedForwardedIp('203.0.113.7, 10.1.0.2', 2, PROXIES)).toBe('203.0.113.7');
    expect(trustedForwardedIp('9.9.9.9, 203.0.113.7, 10.1.0.2', 2, PROXIES)).toBe('203.0.113.7');
    expect(trustedForwardedIp('203.0.113.7, 10.1.0.2, 10.1.0.3', 3, PROXIES)).toBe('203.0.113.7');
  });

  it('believes a hop past the first only when the operator named that proxy', () => {
    // One nginx, two declared, and a client on the household network that wrote an
    // address of its own: a private address is not a proxy of yours for being private.
    expect(trustedForwardedIp('9.9.9.1, 192.168.1.50', 2)).toBeUndefined();
    expect(trustedForwardedIp('9.9.9.1, 192.168.1.50', 2, PROXIES)).toBeUndefined();
    expect(trustedForwardedIp('203.0.113.7, 10.1.0.2', 2)).toBeUndefined();
  });

  it('has no answer when the declaration reaches past the proxies in front', () => {
    // One nginx, two declared, and a client that wrote one entry of its own: the chain
    // is two long, so counting alone would read back the client's invention. What gives
    // it away is the hop between the entry read and this process: a second proxy of
    // yours would be on your own network, and 203.0.113.7 is the address that proxy saw.
    expect(trustedForwardedIp('9.9.9.1, 203.0.113.7', 2)).toBeUndefined();
    expect(trustedForwardedIp('9.9.9.1, 9.9.9.2, 203.0.113.7', 2, PROXIES)).toBeUndefined();
    // Three declared, two of them real: the far hop is a proxy of yours, the near one
    // is not, and one stranger anywhere in that stretch is enough to refuse the chain.
    expect(trustedForwardedIp('9.9.9.1, 203.0.113.7, 10.1.0.2', 3, PROXIES)).toBeUndefined();
  });

  it('has no answer when the chain is shorter than the declaration', () => {
    expect(trustedForwardedIp(undefined, 1)).toBeUndefined();
    expect(trustedForwardedIp('', 1)).toBeUndefined();
    expect(trustedForwardedIp('  ,  ', 1)).toBeUndefined();
    // One proxy's worth of header where two were declared: nothing here was written by
    // the second one, so there is nothing to trust and the guard falls back.
    expect(trustedForwardedIp('203.0.113.7', 2)).toBeUndefined();
  });

  it('reads nothing at all when no proxy is declared', () => {
    for (const header of ['203.0.113.7', '9.9.9.9, 203.0.113.7', undefined]) {
      expect(trustedForwardedIp(header, 0)).toBeUndefined();
    }
  });

  it('takes repeated header lines in the order the proxies appended them', () => {
    // Node joins repeated lines itself; an array is the same chain, same order.
    expect(trustedForwardedIp(['9.9.9.9', '203.0.113.7'], 1)).toBe('203.0.113.7');
    expect(trustedForwardedIp(['9.9.9.9', '10.1.0.2'], 2, PROXIES)).toBe('9.9.9.9');
    expect(trustedForwardedIp(' 203.0.113.7 ,  10.1.0.2 ', 2, PROXIES)).toBe('203.0.113.7');
  });

  it('does trust a client-written header when nothing is in front, which the setting swears there is', () => {
    // The cost of the declaration, stated rather than hidden: a positive
    // TRUSTED_PROXY_HOPS says a proxy is in front AND that this process cannot be
    // reached around it. Reached directly, a request writes this value itself.
    // docs/src/content/docs/install/behind-a-proxy.mdx carries that condition next to the
    // variable, which is why
    // BIND_ADDRESS=127.0.0.1 belongs with it.
    expect(trustedForwardedIp('9.9.9.9', 1)).toBe('9.9.9.9');
  });
});

/**
 * The same three questions against a running server, since the reading above only
 * matters if it is what the guard actually keys its counters on.
 *
 * Two applications: the one at the top of this file declares no proxy, and this one
 * declares a single hop through a real `validateEnv`, so the variable name and its
 * coercion are exercised end to end rather than mocked. The controller is its own class
 * because @nestjs/throttler keys a counter on the class and handler as well as the
 * address, and this file's other routes must not lend it any budget.
 */
@Controller('proxied')
class ProxiedProbeController {
  @ThrottleCredentials()
  @Post('reader')
  reader() {
    return { ok: true };
  }

  @ThrottleCredentials()
  @Post('forged')
  forged() {
    return { ok: true };
  }

  @ThrottleCredentials()
  @Post('bare')
  bare() {
    return { ok: true };
  }

  @ThrottleCredentials()
  @Post('range')
  range() {
    return { ok: true };
  }
}

describe('behind a declared reverse proxy', () => {
  let proxied: NestExpressApplication;
  let proxiedBase: string;
  let warn: MockInstance<typeof Logger.prototype.warn>;

  /** One reader as their nginx describes them: it appends what it saw, at the end. */
  const behindProxy = (chain: string) => ({
    method: 'POST',
    headers: { 'X-Forwarded-For': chain },
  });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () =>
              validateEnv({
                DATABASE_URL: 'postgresql://badlen:secret@db:5432/badlen?schema=public',
                JWT_ACCESS_SECRET: 'x'.repeat(32),
                SECRET_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
                // The declaration under test, spelled the way an operator spells it.
                TRUSTED_PROXY_HOPS: '1',
              }),
          ],
        }),
        ThrottlerModule.forRoot(THROTTLER_OPTIONS),
      ],
      controllers: [ProxiedProbeController],
      providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
    }).compile();
    proxied = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    proxied.use(localeContext());
    proxied.setGlobalPrefix('api');
    await proxied.listen(0);
    proxiedBase = `http://127.0.0.1:${listeningPort(proxied)}`;
  });

  afterAll(async () => {
    await proxied.close();
  });

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  /** Fires `count` requests at the second application and returns the statuses. */
  async function fireProxied(path: string, count: number, init: RequestInit): Promise<number[]> {
    const statuses: number[] = [];
    for (let i = 0; i < count; i++) {
      const res = await fetch(`${proxiedBase}${path}`, init);
      statuses.push(res.status);
    }
    return statuses;
  }

  it('gives each reader behind it a budget of their own', async () => {
    const first = await fireProxied(
      '/api/proxied/reader',
      CREDENTIAL_LIMIT,
      behindProxy('203.0.113.1'),
    );
    expect(first).toEqual(Array(CREDENTIAL_LIMIT).fill(201));

    // That reader has spent theirs.
    const blocked = await fetch(`${proxiedBase}/api/proxied/reader`, behindProxy('203.0.113.1'));
    expect(blocked.status).toBe(429);

    // The person on the sofa, same proxy, same second, same route: untouched. This is
    // the whole point of the setting, and it fails without it (see the household test).
    const neighbour = await fetch(`${proxiedBase}/api/proxied/reader`, behindProxy('203.0.113.2'));
    expect(neighbour.status).toBe(201);
    // Nothing to warn about: the chain carried what the declaration promised.
    expect(warn).not.toHaveBeenCalled();
  });

  it('gives a client that forges the header no new budget, however it rotates it', async () => {
    // Every request carries a different invented first hop, exactly what an attacker
    // sends to the proxy to shake off a counter. The proxy still appends the address it
    // saw, which is the same address every time, and that is the one being counted.
    const forging = (n: number) => behindProxy(`9.9.9.${n}, 203.0.113.7`);

    const allowed: number[] = [];
    for (let i = 1; i <= CREDENTIAL_LIMIT; i++) {
      const res = await fetch(`${proxiedBase}/api/proxied/forged`, forging(i));
      allowed.push(res.status);
    }
    expect(allowed).toEqual(Array(CREDENTIAL_LIMIT).fill(201));

    // The eleventh, under an eleventh invented address: refused all the same.
    const blocked = await fetch(`${proxiedBase}/api/proxied/forged`, forging(99));
    expect(blocked.status).toBe(429);
    // And an empty first hop, or a chain of nothing but forgeries, cannot buy one either.
    const padded = await fetch(
      `${proxiedBase}/api/proxied/forged`,
      behindProxy('a, b, c, 203.0.113.7'),
    );
    expect(padded.status).toBe(429);
  });

  it('charges one IPv6 range one budget, however the address moves inside it', async () => {
    // A reader with a routed /64 assigns themselves as many addresses as they like, and
    // the proxy writes each one down. The stock tracker keys that range as one caller;
    // the forwarded reading has to say the same, or the tier refuses nothing.
    const inRange = (n: number) => behindProxy(`2001:db8:1:1::${n.toString(16)}`);

    const spending: number[] = [];
    for (let i = 1; i <= CREDENTIAL_LIMIT; i++) {
      const res = await fetch(`${proxiedBase}/api/proxied/range`, inRange(i));
      spending.push(res.status);
    }
    expect(spending).toEqual(Array(CREDENTIAL_LIMIT).fill(201));

    const moved = await fetch(`${proxiedBase}/api/proxied/range`, inRange(0x1f));
    expect(moved.status).toBe(429);

    // The next range along is a caller of its own, which is what the collapse is for.
    const elsewhere = await fetch(
      `${proxiedBase}/api/proxied/range`,
      behindProxy('2001:db8:1:2::1'),
    );
    expect(elsewhere.status).toBe(201);
  });

  it('falls back to the connecting address when the header is absent, and says so', async () => {
    // A declaration that does not match the stack in front: nothing added the header.
    // The safe reading is the connecting address, which is what an undeclared instance
    // counts, so these requests all share one budget.
    const statuses = await fireProxied('/api/proxied/bare', CREDENTIAL_LIMIT, { method: 'POST' });
    expect(statuses).toEqual(Array(CREDENTIAL_LIMIT).fill(201));
    const blocked = await fetch(`${proxiedBase}/api/proxied/bare`, { method: 'POST' });
    expect(blocked.status).toBe(429);

    // Silence here is the part that would leave a household with no way to find out.
    // Once a minute, not once per request: ten requests, one line.
    expect(warn).toHaveBeenCalledTimes(1);
    const line = warn.mock.calls[0]?.[0] as string;
    expect(line).toContain('TRUSTED_PROXY_HOPS is 1');
    expect(line).toContain('0 X-Forwarded-For addresses');
    expect(line).toMatch(/charged to the connecting address/);
    // What the one line stands for, and why the next nine wrote nothing: a lasting
    // misconfiguration then reads as lasting instead of as a single odd request.
    expect(line).toContain('covers 1 request');
    expect(line).toContain('repeats at most once a minute');
  });
});

/**
 * The same application, told there are two proxies in front when there is one. The
 * mistake the install page used to call harmless: the client then writes the entry the
 * declaration reaches, so the only thing that still tells the two apart is what stands
 * between that entry and this process.
 */
@Controller('overdeclared')
class OverDeclaredProbeController {
  @ThrottleCredentials()
  @Post('padded')
  padded() {
    return { ok: true };
  }
}

describe('with more proxies declared than are in front', () => {
  let app: NestExpressApplication;
  let base: string;
  let warn: MockInstance<typeof Logger.prototype.warn>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () =>
              validateEnv({
                DATABASE_URL: 'postgresql://badlen:secret@db:5432/badlen?schema=public',
                JWT_ACCESS_SECRET: 'x'.repeat(32),
                SECRET_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
                // One nginx in front, two declared.
                TRUSTED_PROXY_HOPS: '2',
              }),
          ],
        }),
        ThrottlerModule.forRoot(THROTTLER_OPTIONS),
      ],
      controllers: [OverDeclaredProbeController],
      providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    app.use(localeContext());
    app.setGlobalPrefix('api');
    await app.listen(0);
    base = `http://127.0.0.1:${listeningPort(app)}`;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('refuses the entry the client wrote, so the tier still counts', async () => {
    // What a single nginx produces from a client that sent one address of its own: the
    // invention first, the address the proxy saw last. Reading two hops in lands on the
    // invention, and a fresh one per request would be a fresh budget per request.
    const padded = (n: number) => ({
      method: 'POST',
      headers: { 'X-Forwarded-For': `9.9.9.${n}, 203.0.113.7` },
    });

    const spending: number[] = [];
    for (let i = 1; i <= CREDENTIAL_LIMIT; i++) {
      const res = await fetch(`${base}/api/overdeclared/padded`, padded(i));
      spending.push(res.status);
    }
    expect(spending).toEqual(Array(CREDENTIAL_LIMIT).fill(201));

    // The eleventh, under an eleventh invention: the connecting address is what paid for
    // all of them, so the tier refuses this one.
    const blocked = await fetch(`${base}/api/overdeclared/padded`, padded(99));
    expect(blocked.status).toBe(429);

    // And the operator hears about it, which is what the install page tells them to grep
    // for: the mistake is theirs to correct, and nothing else in the log says so.
    expect(warn).toHaveBeenCalledTimes(1);
    const line = warn.mock.calls[0]?.[0] as string;
    expect(line).toContain('TRUSTED_PROXY_HOPS is 2');
    expect(line).toContain('203.0.113.7');
    expect(line).toMatch(/charged to the connecting address/);
  });
});

describe('with proxies named that do not include the connecting one', () => {
  @Controller('unnamed')
  class UnnamedPeerProbeController {
    @ThrottleCredentials()
    @Post('reader')
    reader() {
      return { ok: true };
    }
  }

  let unnamed: NestExpressApplication;
  let warn: MockInstance<typeof Logger.prototype.warn>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () =>
              validateEnv({
                DATABASE_URL: 'postgresql://badlen:secret@db:5432/badlen?schema=public',
                JWT_ACCESS_SECRET: 'x'.repeat(32),
                SECRET_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
                TRUSTED_PROXY_HOPS: '1',
                // The loopback this suite connects from is not in it.
                TRUSTED_PROXY_ADDRESSES: '10.1.0.0/24',
              }),
          ],
        }),
        ThrottlerModule.forRoot(THROTTLER_OPTIONS),
      ],
      controllers: [UnnamedPeerProbeController],
      providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
    }).compile();
    unnamed = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    unnamed.use(localeContext());
    unnamed.setGlobalPrefix('api');
    await unnamed.listen(0);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterAll(async () => {
    warn.mockRestore();
    await unnamed.close();
  });

  it('charges the connecting address whatever the header says, and says why', async () => {
    const url = `http://127.0.0.1:${listeningPort(unnamed)}/api/unnamed/reader`;
    const asReader = (n: number) => ({
      method: 'POST',
      headers: { 'X-Forwarded-For': `203.0.113.${n}` },
    });
    for (let i = 1; i <= CREDENTIAL_LIMIT; i++) {
      expect((await fetch(url, asReader(i))).status).toBe(201);
    }
    expect((await fetch(url, asReader(99))).status).toBe(429);

    expect(warn).toHaveBeenCalledTimes(1);
    const line = warn.mock.calls[0]?.[0] as string;
    expect(line).toContain('127.0.0.1 stands between it and this process');
    expect(line).toContain('TRUSTED_PROXY_ADDRESSES does not name it');
  });
});

/**
 * The counterfactual for the setting: the same two readers, the same proxy, on an
 * application that declares nothing. They share one budget, which is the behaviour
 * shipped today and the behaviour an instance keeps until its operator says otherwise.
 */
describe('with no proxy declared', () => {
  it('ignores X-Forwarded-For, so two readers behind one proxy share a budget', async () => {
    const statuses = await fire('/api/probe/household', CREDENTIAL_LIMIT, {
      method: 'POST',
      headers: { 'X-Forwarded-For': '203.0.113.1' },
    });
    expect(statuses).toEqual(Array(CREDENTIAL_LIMIT).fill(201));

    const neighbour = await fetch(`${base}/api/probe/household`, {
      method: 'POST',
      headers: { 'X-Forwarded-For': '203.0.113.2' },
    });
    expect(neighbour.status).toBe(429);
  });
});
