import { describe, it, expect } from 'vitest';
import 'reflect-metadata';
import { PublicApiController } from './public-api.controller';
import { SCOPES_KEY } from './scopes.decorator';

/**
 * Guards the phase-2 read-only /v1 surface: the new routes must delegate to the
 * existing services scoped by the api key's userId, and each must carry the
 * right @Scopes metadata so ApiKeyGuard can enforce it.
 */

// Reads the scope(s) SetMetadata attached to a controller method handler.
function scopesOf(method: keyof PublicApiController): string[] {
  return Reflect.getMetadata(SCOPES_KEY, PublicApiController.prototype[method]) ?? [];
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

describe('PublicApiController phase-2 routes', () => {
  it('scopes positions/performance/evolution read-only', () => {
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
