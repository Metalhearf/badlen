import { describe, it, expect, vi } from 'vitest';
import { DemoSeedService } from './demo-seed.service';
import { emptyDatabase } from '../common/test-db';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';

/** Which seeding path a start reaches for; the paths themselves are demo-seed.test.ts's. */
async function makeService(opts: { enabled: boolean; demoUser?: { id: string } | null }) {
  const db = await emptyDatabase();
  // A reader beside the demonstration, which no start may take for it.
  await db.seed('User', [
    { id: 'reader-1', email: 'a@example.test', username: 'a', passwordHash: 'x' },
  ]);
  if (opts.demoUser) {
    await db.seed('User', [
      {
        id: opts.demoUser.id,
        email: 'demo@badlen.fr',
        username: 'demo',
        passwordHash: 'x',
        isDemo: true,
      },
    ]);
  }
  const config = {
    get: (key: keyof AppConfig) =>
      key === 'DEMO_SEED_ENABLED' ? opts.enabled : key === 'DEMO_SEED_LOCALE' ? 'fr' : false,
  } as unknown as ConfigService<AppConfig, true>;
  const svc = new DemoSeedService(db.db, config);
  const createUser = vi
    .spyOn(svc as unknown as { createUser: () => Promise<void> }, 'createUser')
    .mockResolvedValue(undefined);
  const refreshIfStale = vi
    .spyOn(svc as unknown as { refreshIfStale: (id: string) => Promise<void> }, 'refreshIfStale')
    .mockResolvedValue(undefined);
  const users = async () =>
    (await db.db.orm.public.User.orderBy((u) => u.id.asc()).all()).map((u) => u.id);
  return { svc, users, createUser, refreshIfStale };
}

describe('demo seeding at boot', () => {
  it('removes a demonstration account an earlier start left, when seeding is off', async () => {
    const { svc, users, createUser } = await makeService({
      enabled: false,
      demoUser: { id: 'demo-1' },
    });
    await svc.onApplicationBootstrap();
    expect(await users()).toEqual(['reader-1']);
    expect(createUser).not.toHaveBeenCalled();
  });

  it('seeds the account when it is absent', async () => {
    const { svc, createUser, refreshIfStale } = await makeService({
      enabled: true,
      demoUser: null,
    });
    await svc.onApplicationBootstrap();
    expect(createUser).toHaveBeenCalledOnce();
    expect(refreshIfStale).not.toHaveBeenCalled();
  });

  it('only re-anchors an account that already exists', async () => {
    const { svc, createUser, refreshIfStale } = await makeService({
      enabled: true,
      demoUser: { id: 'demo-1' },
    });
    await svc.onApplicationBootstrap();
    expect(createUser).not.toHaveBeenCalled();
    expect(refreshIfStale).toHaveBeenCalledWith('demo-1');
  });
});
