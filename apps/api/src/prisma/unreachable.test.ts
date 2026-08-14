import { describe, expect, it } from 'vitest';
import { isDatabaseUnreachable } from './unreachable';

/**
 * The predicate three boot-time hooks lean on.
 *
 * It decides whether a failure is "the database is not there" — in which case the
 * hook logs a line and lets the API come up — or a real fault to raise. Getting it
 * wrong the generous way swallows genuine bugs at startup; getting it wrong the
 * strict way brings back the crash loop it was written for: with Postgres a few
 * seconds behind, the API used to die in `DemoSeedService.onApplicationBootstrap`
 * and the container restarted for ever, with a Prisma stack trace as its only word
 * to the operator.
 */

describe('a failure that means the database was not there', () => {
  it('recognises the socket error the pg adapter surfaces', () => {
    expect(
      isDatabaseUnreachable(Object.assign(new Error('connect'), { code: 'ECONNREFUSED' })),
    ).toBe(true);
    expect(isDatabaseUnreachable(Object.assign(new Error('dns'), { code: 'ENOTFOUND' }))).toBe(
      true,
    );
  });

  it("recognises Prisma's own connection codes", () => {
    for (const code of ['P1000', 'P1001', 'P1002', 'P1017'])
      expect(isDatabaseUnreachable(Object.assign(new Error(code), { code }))).toBe(true);
  });

  it('does not swallow a query that was simply wrong', () => {
    // P2002 is a unique-constraint violation: the database answered, and clearly.
    expect(isDatabaseUnreachable(Object.assign(new Error('unique'), { code: 'P2002' }))).toBe(
      false,
    );
    expect(isDatabaseUnreachable(new Error('anything at all'))).toBe(false);
    expect(isDatabaseUnreachable(null)).toBe(false);
    expect(isDatabaseUnreachable('ECONNREFUSED')).toBe(false);
  });
});
