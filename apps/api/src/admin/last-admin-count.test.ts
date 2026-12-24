import { describe, it, expect } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { emptyDatabase } from '../common/test-db';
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

async function makeService(rows: Row[]) {
  const { db, seed } = await emptyDatabase();
  await seed(
    'User',
    rows.map((r) => ({ ...r, email: `${r.id}@example.test`, username: r.id, passwordHash: 'x' })),
  );
  const service = new AdminService(db, {} as never, {} as never, {} as never, {} as never);
  const users = () =>
    db.orm.public.User.orderBy((u) => u.id.asc())
      .select('id', 'role')
      .all();
  return {
    service,
    /** The accounts still standing, by id. */
    remaining: async () => (await users()).map((u) => u.id),
    /** Every account's role, by id. */
    roles: async () => Object.fromEntries((await users()).map((u) => [u.id, u.role])),
  };
}

describe('deleting the last administrator from the admin tab', () => {
  it('refuses when the only other administrator is the demonstration account', async () => {
    const { service, remaining } = await makeService([
      { id: 'a1', role: 'admin', isDemo: false },
      { id: 'demo', role: 'admin', isDemo: true },
      { id: 'u2', role: 'user', isDemo: false },
    ]);
    await expect(service.deleteUser('u2', 'a1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(await remaining()).toEqual(['a1', 'demo', 'u2']);
  });

  it('still deletes an administrator while another real one remains', async () => {
    const { service, remaining } = await makeService([
      { id: 'a1', role: 'admin', isDemo: false },
      { id: 'a2', role: 'admin', isDemo: false },
    ]);
    await service.deleteUser('a2', 'a1');
    expect(await remaining()).toEqual(['a2']);
  });
});

describe('naming and un-naming an administrator', () => {
  it('names an ordinary user', async () => {
    const { service, roles } = await makeService([
      { id: 'a1', role: 'admin', isDemo: false },
      { id: 'u2', role: 'user', isDemo: false },
    ]);
    await service.setRole('a1', 'u2', 'admin');
    expect(await roles()).toEqual({ a1: 'admin', u2: 'admin' });
  });

  it('refuses to un-name the last real administrator, the demo admin notwithstanding', async () => {
    const { service, roles } = await makeService([
      { id: 'a1', role: 'admin', isDemo: false },
      { id: 'demo', role: 'admin', isDemo: true },
    ]);
    await expect(service.setRole('demo', 'a1', 'user')).rejects.toBeInstanceOf(ForbiddenException);
    expect(await roles()).toEqual({ a1: 'admin', demo: 'admin' });
  });

  it('un-names one administrator while another remains', async () => {
    const { service, roles } = await makeService([
      { id: 'a1', role: 'admin', isDemo: false },
      { id: 'a2', role: 'admin', isDemo: false },
    ]);
    await service.setRole('a1', 'a2', 'user');
    expect(await roles()).toEqual({ a1: 'admin', a2: 'user' });
  });

  it('touches neither the acting administrator nor the demonstration account', async () => {
    const { service, roles } = await makeService([
      { id: 'a1', role: 'admin', isDemo: false },
      { id: 'demo', role: 'user', isDemo: true },
    ]);
    await expect(service.setRole('a1', 'a1', 'user')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setRole('a1', 'demo', 'admin')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(await roles()).toEqual({ a1: 'admin', demo: 'user' });
  });
});
