import { describe, it, expect } from 'vitest';
import { SessionsCleanupService, REVOKED_GRACE_DAYS } from './sessions-cleanup.service';
import type { PrismaService } from '../prisma/prisma.service';

interface Row {
  id: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

const DAY = 86_400_000;

/**
 * In-memory double applying the same OR filter Prisma would, so the test states
 * which rows survive rather than which query was built.
 */
function makeService(rows: Row[]) {
  const prisma = {
    refreshToken: {
      deleteMany: ({
        where,
      }: {
        where: { OR: { expiresAt?: { lt: Date }; revokedAt?: { lt: Date } }[] };
      }) => {
        const expiredBefore = where.OR.find((c) => c.expiresAt)?.expiresAt?.lt;
        const revokedBefore = where.OR.find((c) => c.revokedAt)?.revokedAt?.lt;
        const keep = rows.filter(
          (r) =>
            !(
              (expiredBefore && r.expiresAt < expiredBefore) ||
              (revokedBefore && r.revokedAt && r.revokedAt < revokedBefore)
            ),
        );
        const count = rows.length - keep.length;
        rows.splice(0, rows.length, ...keep);
        return Promise.resolve({ count });
      },
    },
  } as unknown as PrismaService;
  return new SessionsCleanupService(prisma);
}

describe('SessionsCleanupService', () => {
  const now = new Date('2026-07-29T12:00:00Z');
  const at = (offsetDays: number) => new Date(now.getTime() + offsetDays * DAY);

  it('deletes expired tokens and keeps live ones', async () => {
    const rows: Row[] = [
      { id: 'live', expiresAt: at(3), revokedAt: null },
      { id: 'expired', expiresAt: at(-1), revokedAt: null },
    ];
    const removed = await makeService(rows).purge(now);
    expect(removed).toBe(1);
    expect(rows.map((r) => r.id)).toEqual(['live']);
  });

  it('keeps a freshly revoked token for the grace period, then drops it', async () => {
    const rows: Row[] = [
      { id: 'just-revoked', expiresAt: at(5), revokedAt: at(-1) },
      { id: 'long-revoked', expiresAt: at(5), revokedAt: at(-(REVOKED_GRACE_DAYS + 1)) },
    ];
    const removed = await makeService(rows).purge(now);
    expect(removed).toBe(1);
    expect(rows.map((r) => r.id)).toEqual(['just-revoked']);
  });

  it('reports nothing to do on a clean table', async () => {
    const rows: Row[] = [{ id: 'live', expiresAt: at(7), revokedAt: null }];
    expect(await makeService(rows).purge(now)).toBe(0);
    expect(rows).toHaveLength(1);
  });
});
