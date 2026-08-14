// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { HealthController } from './health.controller';
import type { PrismaService } from '../prisma/prisma.service';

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

function controller(queryRaw: () => Promise<unknown>) {
  const prisma = { $queryRaw: vi.fn(queryRaw) } as unknown as PrismaService;
  return new HealthController(prisma);
}

describe('the health route', () => {
  it('answers 200 and db: up when the database answers', async () => {
    const res = responseDouble();
    const body = await controller(async () => [{ '?column?': 1 }]).check(
      res as unknown as Parameters<HealthController['check']>[0],
    );

    expect(res.statusCode).toBe(200);
    expect(body).toEqual({ status: 'ok', db: 'up' });
  });

  it('answers 503 when the database does not', async () => {
    const res = responseDouble();
    const body = await controller(async () => {
      throw Object.assign(new Error('connect'), { code: 'ECONNREFUSED' });
    }).check(res as unknown as Parameters<HealthController['check']>[0]);

    expect(res.statusCode).toBe(503);
    expect(body).toEqual({ status: 'degraded', db: 'down' });
  });
});
