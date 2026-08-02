import { describe, it, expect } from 'vitest';
import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { API_KEY_SCOPES } from '@badlen/shared';
import { PublicApiController } from './public-api.controller';
import { SCOPES_KEY } from './scopes.decorator';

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
  const handler = (PublicApiController.prototype as Record<string, unknown>)[method];
  return typeof handler === 'function'
    ? (Reflect.getMetadata('method', handler) as RequestMethod | undefined)
    : undefined;
}

/** Every handler of the controller, read off the prototype rather than off a list. */
function handlers(): string[] {
  return Object.getOwnPropertyNames(PublicApiController.prototype).filter(
    (name) => name !== 'constructor' && verbOf(name) !== undefined,
  );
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
  const ctrl = new PublicApiController(
    {} as never,
    {} as never,
    {} as never,
    positions as never,
    analytics as never,
    {} as never,
  );
  return { ctrl, calls };
}

const user = { id: 'u1', email: 'a@b.c', username: 'u' } as never;

/**
 * The surface is not read-only, and this is where that is written down.
 *
 * The docblocks used to call `/v1` read-only long after the MCP import tools added
 * four POSTs to it, so a reader deciding how much a leaked key was worth was reading
 * a sentence about a surface that no longer existed. These cases name the write
 * routes one by one and pin each to the scope that gates it: turning one of them
 * public, or dropping its scope, fails here rather than in production.
 */
describe('PublicApiController write surface', () => {
  it('gates each of the four writing routes behind a write scope', () => {
    expect(scopesOf('createAccount')).toEqual(['accounts:write']);
    expect(scopesOf('setBalance')).toEqual(['accounts:write']);
    expect(scopesOf('addHolding')).toEqual(['accounts:write']);
    expect(scopesOf('importTransactions')).toEqual(['transactions:write']);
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
