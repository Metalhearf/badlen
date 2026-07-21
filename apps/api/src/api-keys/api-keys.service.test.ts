import { describe, it, expect, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import { ApiKeysService } from './api-keys.service';

/**
 * In-memory Prisma double for the `apiKey` model. Only the methods the service
 * touches are implemented; enough to exercise create / verify / revoke logic.
 */
interface Row {
  id: string;
  userId: string;
  name: string;
  keyHash: string;
  prefix: string;
  scopes: string[];
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

function makeService() {
  const rows: Row[] = [];
  let seq = 0;
  const prisma = {
    apiKey: {
      create: ({ data }: { data: Partial<Row> }) => {
        const row: Row = {
          id: `k${++seq}`,
          userId: data.userId!,
          name: data.name!,
          keyHash: data.keyHash!,
          prefix: data.prefix!,
          scopes: data.scopes ?? [],
          expiresAt: data.expiresAt ?? null,
          lastUsedAt: null,
          revokedAt: null,
          createdAt: new Date(),
        };
        rows.push(row);
        return Promise.resolve(row);
      },
      findUnique: ({ where }: { where: { keyHash: string } }) =>
        Promise.resolve(rows.find((r) => r.keyHash === where.keyHash) ?? null),
      findMany: ({ where }: { where: { userId: string; revokedAt: null } }) =>
        Promise.resolve(rows.filter((r) => r.userId === where.userId && r.revokedAt === null)),
      update: ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
        const row = rows.find((r) => r.id === where.id)!;
        Object.assign(row, data);
        return Promise.resolve(row);
      },
      updateMany: ({
        where,
        data,
      }: {
        where: { id: string; userId: string; revokedAt: null };
        data: Partial<Row>;
      }) => {
        let count = 0;
        for (const r of rows) {
          if (r.id === where.id && r.userId === where.userId && r.revokedAt === null) {
            Object.assign(r, data);
            count++;
          }
        }
        return Promise.resolve({ count });
      },
    },
  };
  return { svc: new ApiKeysService(prisma as never), rows };
}

describe('ApiKeysService', () => {
  let svc: ApiKeysService;

  beforeEach(() => {
    ({ svc } = makeService());
  });

  it('creates a key, returns the raw key once and stores only its hash', async () => {
    const created = await svc.create('u1', { name: 'Notebook', scopes: ['accounts:read'] });
    expect(created.key).toMatch(/^sk_[0-9a-f]{64}$/);
    expect(created.prefix).toBe(created.key.slice(0, 11));
    // list() never leaks the raw key.
    const list = await svc.list('u1');
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(created.key);
  });

  it('verifies a valid key and rejects the wrong one', async () => {
    const created = await svc.create('u1', {
      name: 'k',
      scopes: ['accounts:read', 'prices:read'],
    });
    const ok = await svc.verify(created.key);
    expect(ok).not.toBeNull();
    expect(ok!.userId).toBe('u1');
    expect(ok!.scopes).toEqual(['accounts:read', 'prices:read']);

    expect(await svc.verify('sk_' + '0'.repeat(64))).toBeNull();
    expect(await svc.verify('not-a-key')).toBeNull();
  });

  it('bumps lastUsedAt on a successful verify', async () => {
    const { svc: s, rows } = makeService();
    const created = await s.create('u1', { name: 'k', scopes: ['accounts:read'] });
    expect(rows[0]!.lastUsedAt).toBeNull();
    await s.verify(created.key);
    // update() runs fire-and-forget; give the microtask queue a tick.
    await Promise.resolve();
    expect(rows[0]!.lastUsedAt).not.toBeNull();
  });

  it('rejects an expired key', async () => {
    const { svc: s, rows } = makeService();
    const created = await s.create('u1', {
      name: 'k',
      scopes: ['accounts:read'],
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    // Force expiry in the stored row.
    rows[0]!.expiresAt = new Date(Date.now() - 1000);
    expect(await s.verify(created.key)).toBeNull();
  });

  it('rejects a revoked key', async () => {
    const created = await svc.create('u1', { name: 'k', scopes: ['accounts:read'] });
    await svc.revoke('u1', created.id);
    expect(await svc.verify(created.key)).toBeNull();
    expect(await svc.list('u1')).toHaveLength(0);
  });

  it('refuses creation with an unfuture expiry', async () => {
    await expect(
      svc.create('u1', {
        name: 'k',
        scopes: ['accounts:read'],
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      }),
    ).rejects.toThrow();
  });

  it('stores the hash, not the plaintext', async () => {
    const { svc: s, rows } = makeService();
    const created = await s.create('u1', { name: 'k', scopes: ['accounts:read'] });
    expect(rows[0]!.keyHash).toBe(createHash('sha256').update(created.key).digest('hex'));
    expect(rows[0]!.keyHash).not.toBe(created.key);
  });
});
