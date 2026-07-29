import { describe, it, expect, vi } from 'vitest';
import { AchievementsService } from './achievements.service';
import { ACHIEVEMENTS, SIGNAL_KEYS } from './registry';

const DAY_MS = 86_400_000;

interface FakeCounts {
  accounts?: number;
  valuedAccounts?: number;
  openAccounts?: number;
  accountsMissingOpenedAt?: number;
  transactions?: number;
  categorizedTransactions?: number;
  categoryRules?: number;
  subCategories?: number;
}

/**
 * Builds the service over a faked Prisma. `counts` drives the derived criteria and
 * `rows` stands for the achievements already stored (the signal-based ones).
 */
function makeService(opts: {
  counts?: FakeCounts;
  rows?: { key: string; unlockedAt: Date; seenAt: Date | null }[];
  daysOld?: number;
  historyFrom?: Date;
  historyTo?: Date;
  isDemo?: boolean;
  investorProfile?: unknown;
  totpEnabled?: boolean;
}) {
  const c = opts.counts ?? {};
  const createMany = vi.fn().mockResolvedValue({ count: 0 });
  const upsert = vi.fn().mockResolvedValue({});
  const updateMany = vi.fn().mockResolvedValue({ count: 0 });

  const prisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue({
        isDemo: opts.isDemo ?? false,
        createdAt: new Date(Date.now() - (opts.daysOld ?? 0) * DAY_MS),
        investorProfile: opts.investorProfile ?? null,
        totpEnabled: opts.totpEnabled ?? false,
      }),
    },
    userAchievement: {
      findMany: vi.fn().mockResolvedValue(opts.rows ?? []),
      createMany,
      upsert,
      updateMany,
    },
    account: {
      // Four distinct account counts, in the order gatherFacts awaits them.
      count: vi
        .fn()
        .mockResolvedValueOnce(c.accounts ?? 0)
        .mockResolvedValueOnce(c.valuedAccounts ?? 0)
        .mockResolvedValueOnce(c.openAccounts ?? c.accounts ?? 0)
        .mockResolvedValueOnce(c.accountsMissingOpenedAt ?? 0),
    },
    netWorthSnapshot: {
      aggregate: vi.fn().mockResolvedValue({
        _min: { date: opts.historyFrom ?? null },
        _max: { date: opts.historyTo ?? null },
      }),
    },
    transaction: {
      count: vi
        .fn()
        .mockResolvedValueOnce(c.transactions ?? 0)
        .mockResolvedValueOnce(c.categorizedTransactions ?? 0),
    },
    categoryRule: { count: vi.fn().mockResolvedValue(c.categoryRules ?? 0) },
    category: { count: vi.fn().mockResolvedValue(c.subCategories ?? 0) },
  };

  return {
    service: new AchievementsService(prisma as never),
    createMany,
    upsert,
    updateMany,
  };
}

const find = (res: { tiers: { achievements: { key: string }[] }[] }, key: string) =>
  res.tiers.flatMap((t) => t.achievements).find((a) => a.key === key)!;

describe('AchievementsService', () => {
  it('gives a brand-new user only the account they just created', async () => {
    const { service } = makeService({});
    const res = await service.build('u1');

    expect(find(res, 'account_created').done).toBe(true);
    expect(find(res, 'first_account').done).toBe(false);
    expect(res.done).toBe(1);
    expect(res.reachedTier).toBe(0);
  });

  it('never blocks a later tier from being earned out of order, but reachedTier stays a prefix', async () => {
    // 2FA (tier 3) is on while tier 1 is unfinished: the achievement counts, the
    // tier does not, so the progressive nav reveal cannot jump ahead.
    const { service } = makeService({ totpEnabled: true });
    const res = await service.build('u1');

    expect(find(res, 'totp_enabled').done).toBe(true);
    expect(res.reachedTier).toBe(0);
    expect(res.tiers.find((t) => t.tier === 3)!.open).toBe(false);
  });

  it('reports progress on countable criteria and closes them at the target', async () => {
    const { service } = makeService({
      counts: { accounts: 2, transactions: 100, categorizedTransactions: 84 },
      daysOld: 120,
    });
    const res = await service.build('u1');

    expect(find(res, 'three_accounts')).toMatchObject({ current: 2, target: 3, done: false });
    expect(find(res, 'categorized_10')).toMatchObject({ current: 10, target: 10, done: true });
    expect(find(res, 'categorized_80')).toMatchObject({ current: 84, target: 80, done: true });
    expect(find(res, 'categorized_95')).toMatchObject({ current: 84, target: 95, done: false });
    // 120 days in: three months earned, six months under way.
    expect(find(res, 'tracked_3m').done).toBe(true);
    expect(find(res, 'tracked_6m')).toMatchObject({ current: 120, target: 180, done: false });
  });

  it('counts nothing categorized when there is nothing to categorize', async () => {
    const { service } = makeService({ counts: { transactions: 0 } });
    const res = await service.build('u1');
    expect(find(res, 'categorized_80')).toMatchObject({ current: 0, done: false });
  });

  it('counts imported history, not just time since sign-up', async () => {
    // Five years of statements imported on day one: that history is real, and the
    // milestones acknowledge it.
    const { service } = makeService({
      daysOld: 1,
      historyFrom: new Date(Date.now() - 5 * 365 * DAY_MS),
      historyTo: new Date(),
    });
    const res = await service.build('u1');

    expect(find(res, 'tracked_3m').done).toBe(true);
    expect(find(res, 'tracked_6m').done).toBe(true);
  });

  it('asks for an opening date on open accounts only, and hides the bar when there are none', async () => {
    // 4 accounts, one of them closed: only the 3 open ones are asked for a date.
    const withAccounts = makeService({
      counts: { accounts: 4, openAccounts: 3, accountsMissingOpenedAt: 1 },
    });
    const res = await withAccounts.service.build('u1');
    expect(find(res, 'accounts_opened_at')).toMatchObject({ current: 2, target: 3, done: false });

    const empty = makeService({});
    const res2 = await empty.service.build('u1');
    expect(find(res2, 'accounts_opened_at').target).toBeUndefined();
  });

  it('resolves signal criteria from what was reported, not from the data', async () => {
    const { service } = makeService({
      rows: [{ key: 'theme_picked', unlockedAt: new Date(), seenAt: new Date() }],
    });
    const res = await service.build('u1');

    expect(find(res, 'theme_picked').done).toBe(true);
    expect(find(res, 'pyramid_visited').done).toBe(false);
  });

  it('marks a first batch of retroactive unlocks as already seen', async () => {
    // An existing user meets a dozen criteria the first time the page is opened;
    // that must not fire a dozen celebrations.
    const { service, createMany } = makeService({
      counts: { accounts: 5, valuedAccounts: 5, transactions: 10, categorizedTransactions: 10 },
      totpEnabled: true,
    });
    const res = await service.build('u1');

    const written = createMany.mock.calls[0]![0].data as { seenAt: Date | null }[];
    expect(written.length).toBeGreaterThan(1);
    expect(written.every((w) => w.seenAt !== null)).toBe(true);
    expect(res.unseen).toEqual([]);
  });

  it('announces later unlocks as unseen', async () => {
    const { service, createMany } = makeService({
      counts: { accounts: 1 },
      rows: [{ key: 'theme_picked', unlockedAt: new Date(), seenAt: new Date() }],
    });
    const res = await service.build('u1');

    const written = createMany.mock.calls[0]![0].data as { key: string; seenAt: Date | null }[];
    expect(written.every((w) => w.seenAt === null)).toBe(true);
    expect(res.unseen).toContain('first_account');
    expect(res.unseen).not.toContain('theme_picked');
  });

  it('judges the read-only demo account on its real data, and writes nothing', async () => {
    // No pretending it earned everything: the same criteria are applied to the
    // seeded data, and nothing is stored because the account cannot be written to.
    const { service, createMany } = makeService({
      isDemo: true,
      counts: { accounts: 5, valuedAccounts: 5 },
    });
    const res = await service.build('demo');

    expect(find(res, 'first_account').done).toBe(true);
    expect(find(res, 'totp_enabled').done).toBe(false);
    // Signal criteria are never recorded for the demo, so they stay open.
    expect(find(res, 'theme_picked').done).toBe(false);
    expect(res.pct).toBeLessThan(100);
    expect(res.unseen).toEqual([]);
    expect(createMany).not.toHaveBeenCalled();
  });

  it('refuses to hand out a derived unlock through the signal endpoint', async () => {
    const { service, upsert } = makeService({});
    await expect(service.record('u1', 'totp_enabled')).rejects.toThrow(/inconnu/);
    await expect(service.record('u1', 'nope')).rejects.toThrow(/inconnu/);
    expect(upsert).not.toHaveBeenCalled();

    await service.record('u1', 'tool_used');
    expect(upsert).toHaveBeenCalledOnce();
  });

  it('ignores signals from the demo account', async () => {
    const { service, upsert } = makeService({ isDemo: true });
    await service.record('demo', 'tool_used');
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe('registry', () => {
  it('holds four tiers of unique keys, none of them countable and yes/no at once by accident', () => {
    const keys = ACHIEVEMENTS.map((a) => a.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(ACHIEVEMENTS.map((a) => a.tier))).toEqual(new Set([1, 2, 3, 4]));
    // Signals are exactly the criteria with no way to derive them.
    expect([...SIGNAL_KEYS].every((k) => ACHIEVEMENTS.some((a) => a.key === k))).toBe(true);
  });
});
