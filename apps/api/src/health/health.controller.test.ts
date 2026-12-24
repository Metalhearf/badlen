// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { HealthController } from './health.controller';
import { emptyDatabase } from '../common/test-db';
import { openDatabase, type Db } from '../prisma/db';

/**
 * What the container's health check reads.
 *
 * `docker-compose.yml` calls `/api/health` and exits on the status code alone, so the
 * status code is the whole contract: an application whose database is gone has to
 * answer something other than `200`, or `docker compose ps` reports `healthy` for a
 * container that cannot serve one page.
 */

/** A response double that records what the handler set on it. */
function responseDouble() {
  return {
    statusCode: 0,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
  };
}

type Reply = Parameters<HealthController['check']>[0];

describe('the health route', () => {
  it('answers 200 and db: up when the database answers', async () => {
    const res = responseDouble();
    const { db } = await emptyDatabase();
    const body = await new HealthController(db).check(res as unknown as Reply);

    expect(res.statusCode).toBe(200);
    expect(body).toEqual({ status: 'ok', db: 'up' });
  });

  it('answers 503 when the database does not', async () => {
    const res = responseDouble();
    // Port 1 refuses at once on any machine: a server that is not there.
    const gone: Db = openDatabase('postgresql://badlen@127.0.0.1:1/badlen');
    try {
      const body = await new HealthController(gone).check(res as unknown as Reply);

      expect(res.statusCode).toBe(503);
      expect(body).toEqual({ status: 'degraded', db: 'down' });
    } finally {
      await gone.close();
    }
  });
});
