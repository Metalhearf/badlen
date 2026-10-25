import { describe, it, expect } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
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
  const updated: { id: string; role: string }[] = [];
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
      update: ({ where, data }: { where: { id: string }; data: { role: string } }) => {
        updated.push({ id: where.id, role: data.role });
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
  return { service, deleted, updated };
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

describe('naming and un-naming an administrator', () => {
  it('names an ordinary user', async () => {
    const { service, updated } = makeService([
      { id: 'a1', role: 'admin', isDemo: false },
      { id: 'u2', role: 'user', isDemo: false },
    ]);
    await service.setRole('a1', 'u2', 'admin');
    expect(updated).toEqual([{ id: 'u2', role: 'admin' }]);
  });

  it('refuses to un-name the last real administrator, the demo admin notwithstanding', async () => {
    const { service, updated } = makeService([
      { id: 'a1', role: 'admin', isDemo: false },
      { id: 'demo', role: 'admin', isDemo: true },
    ]);
    await expect(service.setRole('demo', 'a1', 'user')).rejects.toBeInstanceOf(ForbiddenException);
    expect(updated).toEqual([]);
  });

  it('un-names one administrator while another remains', async () => {
    const { service, updated } = makeService([
      { id: 'a1', role: 'admin', isDemo: false },
      { id: 'a2', role: 'admin', isDemo: false },
    ]);
    await service.setRole('a1', 'a2', 'user');
    expect(updated).toEqual([{ id: 'a2', role: 'user' }]);
  });

  it('touches neither the acting administrator nor the demonstration account', async () => {
    const { service, updated } = makeService([
      { id: 'a1', role: 'admin', isDemo: false },
      { id: 'demo', role: 'user', isDemo: true },
    ]);
    await expect(service.setRole('a1', 'a1', 'user')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setRole('a1', 'demo', 'admin')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(updated).toEqual([]);
  });
});
