import { describe, it, expect, vi } from 'vitest';
import { DemoSeedService } from './demo-seed.service';
import { SettingsService, DEMO_KEY } from '../settings/settings.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';

/**
 * Demo mode is admin-tunable at runtime, with `DEMO_SEED_ENABLED` as the fallback
 * for a fresh install. Turning it off must not destroy anything: the account and
 * its sample data stay so that turning it back on is instant.
 */

/** In-memory stand-in for the key/value settings table. */
function makeSettings(rows: Record<string, string> = {}) {
  const prisma = {
    appSetting: {
      findUnique: ({ where }: { where: { key: string } }) =>
        Promise.resolve(where.key in rows ? { key: where.key, value: rows[where.key] } : null),
      upsert: ({ where, create }: { where: { key: string }; create: { value: string } }) => {
        rows[where.key] = create.value;
        return Promise.resolve({ key: where.key, value: create.value });
      },
    },
  } as unknown as PrismaService;
  return { settings: new SettingsService(prisma), rows };
}

function makeService(opts: {
  envEnabled: boolean;
  persisted?: Record<string, string>;
  demoUser?: { id: string } | null;
}) {
  const { settings, rows } = makeSettings(opts.persisted ?? {});
  const revoked: unknown[] = [];
  const prisma = {
    user: { findFirst: () => Promise.resolve(opts.demoUser ?? null) },
    refreshToken: {
      updateMany: (args: unknown) => {
        revoked.push(args);
        return Promise.resolve({ count: 0 });
      },
    },
  } as unknown as PrismaService;
  const config = {
    get: (key: keyof AppConfig) =>
      key === 'DEMO_SEED_ENABLED' ? opts.envEnabled : key === 'DEMO_SEED_LOCALE' ? 'fr' : undefined,
  } as unknown as ConfigService<AppConfig, true>;
  const svc = new DemoSeedService(prisma, config, settings);
  // The seeding paths themselves are exercised by demo-model.test.ts; here we
  // only care about which one the toggle reaches for.
  const createUser = vi
    .spyOn(svc as unknown as { createUser: () => Promise<void> }, 'createUser')
    .mockResolvedValue(undefined);
  const refreshIfStale = vi
    .spyOn(svc as unknown as { refreshIfStale: (id: string) => Promise<void> }, 'refreshIfStale')
    .mockResolvedValue(undefined);
  return { svc, rows, createUser, refreshIfStale, revoked };
}

describe('demo mode toggle', () => {
  it('falls back to the env var when nothing is persisted', async () => {
    expect(await makeService({ envEnabled: true }).svc.isEnabled()).toBe(true);
    expect(await makeService({ envEnabled: false }).svc.isEnabled()).toBe(false);
  });

  it('lets the persisted setting win over the env var, both ways', async () => {
    const off = makeService({ envEnabled: true, persisted: { [DEMO_KEY]: 'false' } });
    expect(await off.svc.isEnabled()).toBe(false);
    const on = makeService({ envEnabled: false, persisted: { [DEMO_KEY]: 'true' } });
    expect(await on.svc.isEnabled()).toBe(true);
  });

  it('seeds the account when enabled while it is absent', async () => {
    const { svc, rows, createUser, refreshIfStale } = makeService({
      envEnabled: false,
      demoUser: null,
    });
    await svc.setEnabled(true);
    expect(rows[DEMO_KEY]).toBe('true');
    expect(createUser).toHaveBeenCalledOnce();
    expect(refreshIfStale).not.toHaveBeenCalled();
    expect(await svc.isEnabled()).toBe(true);
  });

  it('only re-anchors when enabled while the account already exists', async () => {
    const { svc, createUser, refreshIfStale } = makeService({
      envEnabled: false,
      demoUser: { id: 'demo-1' },
    });
    await svc.setEnabled(true);
    expect(createUser).not.toHaveBeenCalled();
    expect(refreshIfStale).toHaveBeenCalledWith('demo-1');
  });

  it('touches no data when disabled: the account and its history survive', async () => {
    const { svc, rows, createUser, refreshIfStale } = makeService({
      envEnabled: true,
      demoUser: { id: 'demo-1' },
    });
    await svc.setEnabled(false);
    expect(rows[DEMO_KEY]).toBe('false');
    expect(createUser).not.toHaveBeenCalled();
    expect(refreshIfStale).not.toHaveBeenCalled();
  });

  it('ends every demo session when disabled, so none of them keeps the account open', async () => {
    const { svc, revoked } = makeService({ envEnabled: true, demoUser: { id: 'demo-1' } });
    await svc.setEnabled(false);
    expect(revoked).toEqual([
      {
        where: { revokedAt: null, user: { isDemo: true } },
        data: { revokedAt: expect.any(Date) },
      },
    ]);
  });

  it('ends them at boot too, for a mode turned off in the environment', async () => {
    const { svc, revoked } = makeService({ envEnabled: false, demoUser: { id: 'demo-1' } });
    await svc.onApplicationBootstrap();
    expect(revoked).toHaveLength(1);
  });

  it('skips the bootstrap seed and the nightly refresh while disabled', async () => {
    const { svc, createUser, refreshIfStale } = makeService({
      envEnabled: true,
      persisted: { [DEMO_KEY]: 'false' },
      demoUser: { id: 'demo-1' },
    });
    await svc.onApplicationBootstrap();
    await svc.refreshDaily();
    expect(createUser).not.toHaveBeenCalled();
    expect(refreshIfStale).not.toHaveBeenCalled();
  });

  it('re-anchors on the nightly refresh while enabled', async () => {
    const { svc, refreshIfStale } = makeService({
      envEnabled: false,
      persisted: { [DEMO_KEY]: 'true' },
      demoUser: { id: 'demo-1' },
    });
    await svc.refreshDaily();
    expect(refreshIfStale).toHaveBeenCalledWith('demo-1');
  });
});

describe('the demo account address', () => {
  it('moves an account seeded under an older address, without creating another', async () => {
    const updates: unknown[] = [];
    const prisma = {
      user: {
        updateMany: (args: unknown) => {
          updates.push(args);
          return Promise.resolve({ count: 1 });
        },
      },
      netWorthSnapshot: { findFirst: () => Promise.resolve({ date: new Date() }) },
    } as unknown as PrismaService;
    const svc = new DemoSeedService(
      prisma,
      { get: () => 'fr' } as unknown as ConfigService<AppConfig, true>,
      {} as SettingsService,
    );
    await (svc as unknown as { refreshIfStale: (id: string) => Promise<void> }).refreshIfStale(
      'demo-1',
    );
    expect(updates).toEqual([
      {
        where: { id: 'demo-1', email: { not: 'demo@badlen.fr' } },
        data: { email: 'demo@badlen.fr' },
      },
    ]);
  });
});
