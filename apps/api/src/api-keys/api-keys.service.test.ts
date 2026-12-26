import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { emptyDatabase } from '../common/test-db';
import { ApiKeysService } from './api-keys.service';

/** The service over the database, with its one reader and a way to read the stored key. */
async function makeService() {
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'u1', email: 'u1@example.test', username: 'u1', passwordHash: 'x' }]);
  /** The one key a case creates, as stored. */
  const stored = () => db.orm.public.ApiKey.firstOrThrow();
  return { svc: new ApiKeysService(db), db, stored };
}

describe('ApiKeysService', () => {
  let svc: ApiKeysService;

  beforeEach(async () => {
    ({ svc } = await makeService());
  });

  it('creates a key, returns the raw key once and stores only its hash', async () => {
    const created = await svc.create('u1', { name: 'Notebook', scopes: ['accounts:read'] }, 'x');
    expect(created.key).toMatch(/^sk_[0-9a-f]{64}$/);
    expect(created.prefix).toBe(created.key.slice(0, 11));
    // list() never leaks the raw key.
    const list = await svc.list('u1');
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(created.key);
  });

  it('verifies a valid key and rejects the wrong one', async () => {
    const created = await svc.create(
      'u1',
      {
        name: 'k',
        scopes: ['accounts:read', 'prices:read'],
      },
      'x',
    );
    const ok = await svc.verify(created.key);
    expect(ok).not.toBeNull();
    expect(ok!.userId).toBe('u1');
    expect(ok!.scopes).toEqual(['accounts:read', 'prices:read']);

    expect(await svc.verify('sk_' + '0'.repeat(64))).toBeNull();
    expect(await svc.verify('not-a-key')).toBeNull();
  });

  it('bumps lastUsedAt on a successful verify', async () => {
    const { svc: s, stored } = await makeService();
    const created = await s.create('u1', { name: 'k', scopes: ['accounts:read'] }, 'x');
    expect((await stored()).lastUsedAt).toBeNull();
    await s.verify(created.key);
    // The write runs fire-and-forget, so it lands after verify has answered.
    await vi.waitFor(async () => expect((await stored()).lastUsedAt).not.toBeNull());
  });

  it('rejects an expired key', async () => {
    const { svc: s, db } = await makeService();
    const created = await s.create(
      'u1',
      {
        name: 'k',
        scopes: ['accounts:read'],
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
      'x',
    );
    // Force expiry in the stored row.
    await db.orm.public.ApiKey.where({ id: created.id }).updateAll({
      expiresAt: new Date(Date.now() - 1000),
    });
    expect(await s.verify(created.key)).toBeNull();
  });

  it('rejects a revoked key', async () => {
    const created = await svc.create('u1', { name: 'k', scopes: ['accounts:read'] }, 'x');
    await svc.revoke('u1', created.id);
    expect(await svc.verify(created.key)).toBeNull();
    expect(await svc.list('u1')).toHaveLength(0);
  });

  it('refuses creation with an unfuture expiry', async () => {
    await expect(
      svc.create(
        'u1',
        {
          name: 'k',
          scopes: ['accounts:read'],
          expiresAt: new Date(Date.now() - 1000).toISOString(),
        },
        'x',
      ),
    ).rejects.toThrow();
  });

  it('stores the hash, not the plaintext', async () => {
    const { svc: s, stored } = await makeService();
    const created = await s.create('u1', { name: 'k', scopes: ['accounts:read'] }, 'x');
    const { keyHash } = await stored();
    expect(keyHash).toBe(createHash('sha256').update(created.key).digest('hex'));
    expect(keyHash).not.toBe(created.key);
  });
});
