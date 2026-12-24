import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyDatabase, startDatabase } from './test-db';

afterEach(() => vi.useRealTimers());

// A relay test that fakes setTimeout timed out in the whole suite: PostgreSQL had armed
// its statistics timer on the real clock and checked it against the faked one, so the
// timer was never due and the fake-timer advance never got past it.
describe('the test database under a suite that fakes time', () => {
  // The relay suite fakes Date before its first emptyDatabase(). Started on the faked
  // clock, PostgreSQL's first timer fired outside any statement and re-armed itself
  // every millisecond.
  it('starts PostgreSQL on the real clock', async () => {
    const before = Date.now();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2020-01-01T00:00:00.000Z'));
    const pglite = await startDatabase();
    try {
      const { rows } = await pglite.query<{ at: Date }>('SELECT pg_postmaster_start_time() AS at');
      expect(rows[0]!.at.getTime()).toBeGreaterThanOrEqual(before);
    } finally {
      vi.useRealTimers();
      await pglite.close();
    }
  });

  it('keeps PostgreSQL on the real clock', async () => {
    const { sql } = await emptyDatabase();
    const before = Date.now();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2020-01-01T00:00:00.000Z'));
    const [row] = await sql<{ at: Date }>('SELECT clock_timestamp() AS at');
    expect(row!.at.getTime()).toBeGreaterThanOrEqual(before);
  });
});
