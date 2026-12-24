import { describe, expect, it } from 'vitest';
import { emptyDatabase } from '../common/test-db';
import { openDatabase } from './db';
import { isDatabaseUnreachable } from './unreachable';

/**
 * The predicate three boot-time hooks lean on.
 *
 * It decides whether a failure is "the database is not there", in which case the hook
 * logs a line and lets the API come up, or a real fault to raise. Getting it wrong the
 * generous way swallows genuine bugs at startup; getting it wrong the strict way is a
 * crash loop: with Postgres a few seconds behind, the API dies in
 * `DemoSeedService.onApplicationBootstrap` and the container restarts for ever, with a
 * Prisma stack trace as its only word to the operator.
 */

/** What a query throws, caught. */
async function failureOf(query: Promise<unknown>): Promise<unknown> {
  return query.then(
    () => expect.unreachable('the query was expected to fail'),
    (err: unknown) => err,
  );
}

describe('a failure that means the database was not there', () => {
  it('recognises a refused connection', async () => {
    const db = openDatabase('postgresql://badlen@127.0.0.1:1/badlen');
    try {
      expect(isDatabaseUnreachable(await failureOf(db.orm.public.User.first()))).toBe(true);
    } finally {
      await db.close();
    }
  });

  it('recognises a refused password, which no query can fix either', () => {
    // The shape Prisma gives the server's 28P01, read from a real refusal.
    const refused = Object.assign(new Error('password authentication failed for user "badlen"'), {
      name: 'SqlQueryError',
      kind: 'sql_query',
      sqlState: '28P01',
    });
    expect(isDatabaseUnreachable(refused)).toBe(true);
  });

  it('does not swallow a query that was simply wrong', async () => {
    const { db, seed } = await emptyDatabase();
    await seed('User', [{ id: 'u', email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
    // A unique-constraint violation: the database answered, and clearly.
    const duplicate = await failureOf(
      db.orm.public.User.create({ email: 'a@example.test', username: 'b', passwordHash: 'x' }),
    );
    expect(duplicate).toMatchObject({ sqlState: '23505' });
    expect(isDatabaseUnreachable(duplicate)).toBe(false);
    expect(isDatabaseUnreachable(new Error('anything at all'))).toBe(false);
    expect(isDatabaseUnreachable(null)).toBe(false);
    expect(isDatabaseUnreachable('ECONNREFUSED')).toBe(false);
  });
});
