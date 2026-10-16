import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { AdminService } from './admin.service';

/**
 * Who counts as an administrator, when the answer decides whether the last one
 * may go.
 *
 * The promotion at boot counts with `isDemo: false` and the deletion guard used
 * to count without it. The boot one is right: the demonstration account is
 * read-only, so an administrator badge on it administers nothing, and letting it
 * stand in for the last real administrator would let the real one be deleted
 * while the instance keeps no one able to administer it.
 */

interface Row {
  id: string;
  role: string;
  isDemo: boolean;
}

function makeService(rows: Row[]) {
  const deleted: string[] = [];
  const prisma = {
    user: {
      findUnique: ({ where }: { where: { id: string } }) =>
        Promise.resolve(rows.find((r) => r.id === where.id) ?? null),
      count: ({ where }: { where: { role?: string; isDemo?: boolean } }) =>
        Promise.resolve(
          rows.filter(
            (r) =>
              (where.role === undefined || r.role === where.role) &&
              (where.isDemo === undefined || r.isDemo === where.isDemo),
          ).length,
        ),
      delete: ({ where }: { where: { id: string } }) => {
        deleted.push(where.id);
        return Promise.resolve({ id: where.id });
      },
    },
  };
  const service = new AdminService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { service, deleted };
}

describe('deleting the last administrator from the admin tab', () => {
  it('refuses when the only other administrator is the demonstration account', async () => {
    const { service, deleted } = makeService([
      { id: 'a1', role: 'admin', isDemo: false },
      { id: 'demo', role: 'admin', isDemo: true },
      { id: 'u2', role: 'user', isDemo: false },
    ]);
    await expect(service.deleteUser('u2', 'a1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(deleted).toEqual([]);
  });

  it('still deletes an administrator while another real one remains', async () => {
    const { service, deleted } = makeService([
      { id: 'a1', role: 'admin', isDemo: false },
      { id: 'a2', role: 'admin', isDemo: false },
    ]);
    await service.deleteUser('a2', 'a1');
    expect(deleted).toEqual(['a1']);
  });
});
