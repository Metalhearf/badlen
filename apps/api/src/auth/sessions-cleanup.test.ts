import { describe, it, expect } from 'vitest';
import { SessionsCleanupService, REVOKED_GRACE_DAYS } from './sessions-cleanup.service';
import { emptyDatabase } from '../common/test-db';

interface Row {
  id: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

const DAY = 86_400_000;

/** The rows in the table, and the service that purges it, so a test states which rows survive. */
async function makeService(rows: Row[]) {
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'u1', email: 'u1@example.test', username: 'u1', passwordHash: 'x' }]);
  await seed(
    'RefreshToken',
    rows.map((r) => ({ ...r, userId: 'u1', tokenHash: `hash-${r.id}` })),
  );
  const left = async () =>
    (
      await db.orm.public.RefreshToken.orderBy((t) => t.expiresAt.asc())
        .select('id')
        .all()
    ).map((r) => r.id);
  return { service: new SessionsCleanupService(db), left };
}

describe('SessionsCleanupService', () => {
  const now = new Date('2026-07-29T12:00:00Z');
  const at = (offsetDays: number) => new Date(now.getTime() + offsetDays * DAY);

  it('deletes expired tokens and keeps live ones', async () => {
    const rows: Row[] = [
      { id: 'live', expiresAt: at(3), revokedAt: null },
      { id: 'expired', expiresAt: at(-1), revokedAt: null },
    ];
    const { service, left } = await makeService(rows);
    const removed = await service.purge(now);
    expect(removed).toBe(1);
    expect(await left()).toEqual(['live']);
  });

  it('keeps a freshly revoked token for the grace period, then drops it', async () => {
    const rows: Row[] = [
      { id: 'just-revoked', expiresAt: at(5), revokedAt: at(-1) },
      { id: 'long-revoked', expiresAt: at(5), revokedAt: at(-(REVOKED_GRACE_DAYS + 1)) },
    ];
    const { service, left } = await makeService(rows);
    const removed = await service.purge(now);
    expect(removed).toBe(1);
    expect(await left()).toEqual(['just-revoked']);
  });

  it('reports nothing to do on a clean table', async () => {
    const rows: Row[] = [{ id: 'live', expiresAt: at(7), revokedAt: null }];
    const { service, left } = await makeService(rows);
    expect(await service.purge(now)).toBe(0);
    expect(await left()).toHaveLength(1);
  });
});
