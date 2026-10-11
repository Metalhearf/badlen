import { describe, it, expect } from 'vitest';
import 'reflect-metadata';
import { BadRequestException, RequestMethod, ValidationPipe } from '@nestjs/common';
import { API_KEY_SCOPES } from '@badlen/shared';
import { PublicApiController } from './public-api.controller';
import { SCOPES_KEY } from './scopes.decorator';
import { V1ImportDto } from './dto';

/**
 * Guards the /v1 surface: every route must delegate to the existing services scoped
 * by the api key's userId, and each must carry the right @Scopes metadata so
 * ApiKeyGuard can enforce it.
 */

// Reads the scope(s) SetMetadata attached to a controller method handler.
function scopesOf(method: keyof PublicApiController): string[] {
  return Reflect.getMetadata(SCOPES_KEY, PublicApiController.prototype[method]) ?? [];
}

/** `method` is the key @Get/@Post write on the handler; GET is 0 and POST is 1. */
function verbOf(method: string): RequestMethod | undefined {
  const handler = (PublicApiController.prototype as unknown as Record<string, unknown>)[method];
  return typeof handler === 'function'
    ? (Reflect.getMetadata('method', handler) as RequestMethod | undefined)
    : undefined;
}

/** Every handler of the controller, read off the prototype rather than off a list. */
function handlers(): (keyof PublicApiController)[] {
  return Object.getOwnPropertyNames(PublicApiController.prototype).filter(
    (name) => name !== 'constructor' && verbOf(name) !== undefined,
  ) as (keyof PublicApiController)[];
}

function makeController() {
  const calls: { name: string; args: unknown[] }[] = [];
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push({ name, args });
      return { name, args };
    };
  const positions = { computeForUser: record('positions.computeForUser') };
  const analytics = {
    performance: record('analytics.performance'),
    build: record('analytics.build'),
  };
  const accounts = { addHolding: record('accounts.addHolding') };
  const ctrl = new PublicApiController(
    {} as never,
    {} as never,
    {} as never,
    positions as never,
    analytics as never,
    {} as never,
    accounts as never,
    {} as never,
  );
  return { ctrl, calls };
}

const user = { id: 'u1', email: 'a@b.c', username: 'u' } as never;

/**
 * The surface is not read-only, and this is where that is written down.
 *
 * A reader deciding how much a leaked key is worth has to be able to see the four POSTs
 * the MCP import tools reach. These cases name the write routes one by one and pin each
 * to the scope that gates it: turning one of them public, or dropping its scope, fails
 * here rather than in production.
 */
describe('PublicApiController write surface', () => {
  it('gates each of the four writing routes behind a write scope', () => {
    expect(scopesOf('createAccount')).toEqual(['accounts:write']);
    expect(scopesOf('setBalance')).toEqual(['accounts:write']);
    expect(scopesOf('addHolding')).toEqual(['accounts:write']);
    expect(scopesOf('importTransactions')).toEqual(['transactions:write']);
  });

  it('asks the service to refuse a security the account already holds', () => {
    const { ctrl, calls } = makeController();
    const dto = { isin: 'ZZTESTETF018', quantity: '12.5' } as never;
    ctrl.addHolding(user, 'acc-1', dto);
    // The fourth argument is the whole of the difference between the two doors: the
    // application's own route writes a second line of a security already held, since a
    // second entry lot of one fund is ordinary and whoever enters it can see the first.
    // Through a key nobody sees it, and a client repeating itself doubles the portfolio.
    expect(calls).toEqual([{ name: 'accounts.addHolding', args: ['u1', 'acc-1', dto, true] }]);
  });

  it('asks a write scope for the reconcile dry run too, though it writes nothing', () => {
    // It reads the caller's operations against a batch they are about to import, so it
    // belongs to the import gesture rather than to the reading half of the surface.
    expect(scopesOf('reconcile')).toEqual(['transactions:write']);
    expect(verbOf('reconcile')).toBe(RequestMethod.POST);
  });

  it('keeps every GET on a read scope, so no read route can write', () => {
    const gets = handlers().filter((name) => verbOf(name) === RequestMethod.GET);
    expect(gets).toHaveLength(8);
    for (const name of gets) {
      expect(scopesOf(name), name).not.toHaveLength(0);
      for (const scope of scopesOf(name)) expect(scope, name).toMatch(/:read$/);
    }
  });

  it('leaves no declared scope unreachable and invents none the shared list omits', () => {
    const declared = new Set(handlers().flatMap((name) => scopesOf(name)));
    expect([...declared].sort()).toEqual([...API_KEY_SCOPES].sort());
  });
});

describe('PublicApiController phase-2 routes', () => {
  it('scopes positions/performance/evolution to their read scopes', () => {
    expect(scopesOf('positionsList')).toEqual(['positions:read']);
    expect(scopesOf('performance')).toEqual(['analytics:read']);
    expect(scopesOf('evolution')).toEqual(['analytics:read']);
  });

  it('delegates positions to PositionsService scoped by userId', () => {
    const { ctrl, calls } = makeController();
    ctrl.positionsList(user);
    expect(calls).toEqual([{ name: 'positions.computeForUser', args: ['u1'] }]);
  });

  it('delegates performance to AnalyticsService with a parsed rate', () => {
    const { ctrl, calls } = makeController();
    ctrl.performance(user, '3.5');
    expect(calls).toEqual([{ name: 'analytics.performance', args: ['u1', 3.5] }]);
  });

  it('delegates evolution to AnalyticsService.build with a parsed rate', () => {
    const { ctrl, calls } = makeController();
    ctrl.evolution(user, '7');
    expect(calls).toEqual([{ name: 'analytics.build', args: ['u1', 7] }]);
  });

  it('passes undefined rate when absent or invalid so the service default applies', () => {
    const { ctrl, calls } = makeController();
    ctrl.performance(user, undefined);
    ctrl.evolution(user, 'not-a-number');
    expect(calls).toEqual([
      { name: 'analytics.performance', args: ['u1', undefined] },
      { name: 'analytics.build', args: ['u1', undefined] },
    ]);
  });
});

/**
 * Where the global ValidationPipe reaches on this controller, and where it does not.
 *
 * `main.ts` installs a ValidationPipe globally and it covers /v1 like everything else,
 * so `parseRate` cannot justify itself with "no ValidationPipe here". A reader who
 * believed that would think the five POST bodies arrive unchecked, and would also think
 * declaring `rate` as a `number` was all it took to be rid of the hand-parse. These cases
 * run the real pipe, with the real options, on both sides of that line.
 */
describe('PublicApiController against the pipe main.ts really installs', () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const body = { type: 'body', metatype: V1ImportDto, data: undefined } as const;

  it('refuses an unknown key in a POST body, so the pipe is very much here', async () => {
    await expect(
      pipe.transform({ accountId: 'a1', transactions: [], notes: 'x' }, body),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(pipe.transform({ accountId: 'a1', transactions: [] }, body)).resolves.toEqual({
      accountId: 'a1',
      transactions: [],
    });
  });

  it('hands a rate query string over untouched, which is why parseRate exists', async () => {
    // String is one of the natives the pipe declines to validate; with transform on it
    // re-stringifies and returns. Nothing between express and parseRate looks at this.
    const asString = { type: 'query', metatype: String, data: 'rate' } as const;
    await expect(pipe.transform('not-a-number', asString)).resolves.toBe('not-a-number');
    await expect(pipe.transform('3.5', asString)).resolves.toBe('3.5');
  });

  it('would coerce a number-declared rate to NaN rather than refuse it', async () => {
    // The reason the docblock gives for not declaring `rate?: number`: on a query param
    // the pipe coerces with +value, so garbage arrives as NaN instead of as a 400 and
    // reaches the service's arithmetic. Fails the day @nestjs/common starts refusing it.
    const asNumber = { type: 'query', metatype: Number, data: 'rate' } as const;
    await expect(pipe.transform('not-a-number', asNumber)).resolves.toBeNaN();
    await expect(pipe.transform('3.5', asNumber)).resolves.toBe(3.5);
  });
});
