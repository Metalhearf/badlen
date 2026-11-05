import { describe, it, expect, vi } from 'vitest';
import { DemoSeedService } from './demo-seed.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';

/** Which seeding path a start reaches for; the paths themselves are demo-seed.test.ts's. */
function makeService(opts: { enabled: boolean; demoUser?: { id: string } | null }) {
  const findFirst = vi.fn(() => Promise.resolve(opts.demoUser ?? null));
  const deleteMany = vi.fn(() => Promise.resolve({ count: opts.demoUser ? 1 : 0 }));
  const prisma = { user: { findFirst, deleteMany } } as unknown as PrismaService;
  const config = {
    get: (key: keyof AppConfig) =>
      key === 'DEMO_SEED_ENABLED' ? opts.enabled : key === 'DEMO_SEED_LOCALE' ? 'fr' : false,
  } as unknown as ConfigService<AppConfig, true>;
  const svc = new DemoSeedService(prisma, config);
  const createUser = vi
    .spyOn(svc as unknown as { createUser: () => Promise<void> }, 'createUser')
    .mockResolvedValue(undefined);
  const refreshIfStale = vi
    .spyOn(svc as unknown as { refreshIfStale: (id: string) => Promise<void> }, 'refreshIfStale')
    .mockResolvedValue(undefined);
  return { svc, findFirst, deleteMany, createUser, refreshIfStale };
}

describe('demo seeding at boot', () => {
  it('removes a demonstration account an earlier start left, when seeding is off', async () => {
    const { svc, deleteMany, createUser } = makeService({
      enabled: false,
      demoUser: { id: 'demo-1' },
    });
    await svc.onApplicationBootstrap();
    expect(deleteMany).toHaveBeenCalledWith({ where: { isDemo: true } });
    expect(createUser).not.toHaveBeenCalled();
  });

  it('seeds the account when it is absent', async () => {
    const { svc, createUser, refreshIfStale } = makeService({ enabled: true, demoUser: null });
    await svc.onApplicationBootstrap();
    expect(createUser).toHaveBeenCalledOnce();
    expect(refreshIfStale).not.toHaveBeenCalled();
  });

  it('only re-anchors an account that already exists', async () => {
    const { svc, createUser, refreshIfStale } = makeService({
      enabled: true,
      demoUser: { id: 'demo-1' },
    });
    await svc.onApplicationBootstrap();
    expect(createUser).not.toHaveBeenCalled();
    expect(refreshIfStale).toHaveBeenCalledWith('demo-1');
  });
});
