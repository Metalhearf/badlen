import { describe, it, expect, vi } from 'vitest';
import { AchievementsService, type AchievementsResponse } from './achievements.service';
import { ACHIEVEMENTS, SIGNAL_KEYS } from './registry';

const DAY_MS = 86_400_000;

interface FakeCounts {
  accounts?: number;
  valuedAccounts?: number;
  openAccounts?: number;
  accountsNeedingOpenedAt?: number;
  accountsMissingOpenedAt?: number;
  transactions?: number;
  categorizedTransactions?: number;
  categoryRules?: number;
  subCategories?: number;
  lifeEvents?: number;
  cushions?: number;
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
  /** `CourseProgress.lessons` as stored. */
  lessons?: unknown;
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
      // Five distinct account counts, in the order gatherFacts awaits them.
      count: vi
        .fn()
        .mockResolvedValueOnce(c.accounts ?? 0)
        .mockResolvedValueOnce(c.valuedAccounts ?? 0)
        .mockResolvedValueOnce(c.openAccounts ?? c.accounts ?? 0)
        .mockResolvedValueOnce(c.accountsNeedingOpenedAt ?? 0)
        .mockResolvedValueOnce(c.accountsMissingOpenedAt ?? 0),
    },
    netWorthSnapshot: {
      aggregate: vi.fn().mockResolvedValue({
        _min: { date: opts.historyFrom ?? null },
        _max: { date: opts.historyTo ?? null },
      }),
    },
    transaction: {
      // Answered on the `where` and not on the call order: the two counts are read
      // through `countCategorized`, which is free to ask them in whichever order it
      // likes, and a fake that hands back the total when it was asked for the filed
      // rows reports 119 % categorized without a single assertion noticing.
      count: vi.fn(({ where }: { where: { categoryId?: unknown } }) =>
        Promise.resolve(
          where.categoryId === undefined ? (c.transactions ?? 0) : (c.categorizedTransactions ?? 0),
        ),
      ),
    },
    categoryRule: { count: vi.fn().mockResolvedValue(c.categoryRules ?? 0) },
    category: { count: vi.fn().mockResolvedValue(c.subCategories ?? 0) },
    courseProgress: {
      findUnique: vi
        .fn()
        .mockResolvedValue(opts.lessons === undefined ? null : { lessons: opts.lessons }),
    },
    lifeEvent: { count: vi.fn().mockResolvedValue(c.lifeEvents ?? 0) },
    goal: { count: vi.fn().mockResolvedValue(c.cushions ?? 0) },
  };

  return {
    service: new AchievementsService(prisma as never),
    accountCount: prisma.account.count,
    createMany,
    upsert,
    updateMany,
  };
}

const find = (res: AchievementsResponse, key: string) =>
  res.tiers.flatMap((t) => t.achievements).find((a) => a.key === key)!;

describe('AchievementsService', () => {
  it('gives a brand-new user only the account they just created', async () => {
    const { service } = makeService({});
    const res = await service.build('u1');

    expect(find(res, 'account_created').done).toBe(true);
    expect(find(res, 'first_account').done).toBe(false);
    // Plus the review line, met only because no question was missed yet.
    expect(find(res, 'review_passed').done).toBe(true);
    expect(res.done).toBe(2);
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

  it('counts reconstructed history, not just time since sign-up', async () => {
    // Five years of net-worth points on record on day one, which is what the
    // reconstruction produces for a line dated five years back: that history is
    // real, the chart draws it, and the milestones acknowledge it.
    const { service } = makeService({
      daysOld: 1,
      historyFrom: new Date(Date.now() - 5 * 365 * DAY_MS),
      historyTo: new Date(),
    });
    const res = await service.build('u1');

    expect(find(res, 'tracked_3m').done).toBe(true);
    expect(find(res, 'tracked_6m').done).toBe(true);
  });

  it('counts no history for imported operations, only for recorded points', async () => {
    // Ten years of statements pushed into a current account on day two. They write
    // operations, an operation is not a point on the curve, and nothing in the
    // reconstruction reads one, so both milestones still count from sign-up.
    // `import/import.service.test.ts` holds the other half: an import touches no
    // model the chart is drawn from.
    const { service } = makeService({
      counts: { accounts: 1, transactions: 4_000, categorizedTransactions: 4_000 },
      daysOld: 2,
    });
    const res = await service.build('u1');

    expect(find(res, 'tracked_3m')).toMatchObject({ current: 2, target: 90, done: false });
    expect(find(res, 'tracked_6m')).toMatchObject({ current: 2, target: 180, done: false });
  });

  it('asks for an opening date on the accounts whose date it reads, and counts only those', async () => {
    // 8 accounts, 7 of them open, and 3 of those are a PEA, a contract or a loan: the
    // bar is out of 3 and not out of 7. The denominator is the number the reader reads
    // as the size of the job, and while it counted every open account it announced a
    // date for a passbook and a wallet that no screen would ever ask for.
    const withAccounts = makeService({
      counts: {
        accounts: 8,
        openAccounts: 7,
        accountsNeedingOpenedAt: 3,
        accountsMissingOpenedAt: 1,
      },
    });
    const res = await withAccounts.service.build('u1');
    expect(find(res, 'accounts_opened_at')).toMatchObject({ current: 2, target: 3, done: false });

    // And the narrowing is in the query, not only in the arithmetic: both counts name
    // the three types. A positional mock would return the same numbers for a `where`
    // that had dropped the filter.
    const wheres = withAccounts.accountCount.mock.calls.map((c) => c[0]?.where);
    expect(wheres[3]).toEqual({
      userId: 'u1',
      archivedAt: null,
      type: { in: ['pea', 'av', 'loan'] },
    });
    expect(wheres[4]).toEqual({
      userId: 'u1',
      archivedAt: null,
      type: { in: ['pea', 'av', 'loan'] },
      openedAt: null,
    });
  });

  it('ticks the line for a reader who owns no account whose date it reads, without banking it', async () => {
    // A current account and a passbook, both dated by nothing. There is no date to ask
    // for, so the criterion is met, and the bar is left off rather than shown at 0/0.
    // Requiring one of the three types would be a criterion satisfied by opening a
    // product, which is the one thing this list never asks for.
    const { service, createMany } = makeService({ counts: { accounts: 2, openAccounts: 2 } });
    const res = await service.build('u1');

    expect(find(res, 'accounts_opened_at').done).toBe(true);
    expect(find(res, 'accounts_opened_at').target).toBeUndefined();

    // And it is not written down. Banking it here is what put a tick beside "date your
    // PEA, life-insurance and loan accounts" on an account holding one undated loan:
    // the line was taken for good on the first current account, months before the loan
    // arrived, and no revocation could ever give it back. Nothing is revoked by leaving
    // it off the file, because nothing was ever done to earn it.
    const banked = createMany.mock.calls.flatMap((c) =>
      c[0].data.map((r: { key: string }) => r.key),
    );
    expect(banked).not.toContain('accounts_opened_at');
    expect(banked).toContain('account_created');
  });

  it('asks the line again on the day the reader owns something to date', async () => {
    // The same reader, one undated loan later. Nothing was banked, so the line goes back
    // to being asked for rather than sitting ticked over an undated loan.
    const { service } = makeService({
      counts: {
        accounts: 3,
        openAccounts: 3,
        accountsNeedingOpenedAt: 1,
        accountsMissingOpenedAt: 1,
      },
    });
    const res = await service.build('u1');

    expect(find(res, 'accounts_opened_at')).toMatchObject({ current: 0, target: 1, done: false });
  });

  it('leaves the line unticked for a reader who owns no account at all', async () => {
    const { service } = makeService({});
    const res = await service.build('u1');

    expect(find(res, 'accounts_opened_at').done).toBe(false);
  });

  it('keeps the opening-date line for a reader who earned it under the wider rule', async () => {
    // Q53, no revocation: the narrowing can only ever make this easier, but the reader
    // whose eight dated accounts earned the old line still holds it on the day one of
    // them is archived or its date is cleared. The stored row answers, not the count.
    const { service } = makeService({
      counts: {
        accounts: 8,
        openAccounts: 8,
        accountsNeedingOpenedAt: 3,
        accountsMissingOpenedAt: 3,
      },
      rows: [{ key: 'accounts_opened_at', unlockedAt: new Date('2026-01-01'), seenAt: new Date() }],
    });
    const res = await service.build('u1');

    expect(find(res, 'accounts_opened_at')).toMatchObject({ current: 0, target: 3, done: true });
  });

  it('shows the review line met without banking it while no question was missed', async () => {
    const { service, createMany } = makeService({
      lessons: { done: ['a'], answers: {}, reviews: {} },
    });
    const res = await service.build('u1');

    expect(find(res, 'review_passed').done).toBe(true);
    const banked = createMany.mock.calls.flatMap((c) =>
      c[0].data.map((r: { key: string }) => r.key),
    );
    expect(banked).not.toContain('review_passed');
  });

  it('asks for the review while a missed question waits, and earns it on a right answer', async () => {
    const waiting = { step: 0, due: '2026-10-29' };
    const asked = await makeService({ lessons: { reviews: { 'a#0': waiting } } }).service.build(
      'u1',
    );
    expect(find(asked, 'review_passed').done).toBe(false);

    const { service, createMany } = makeService({
      daysOld: 400,
      rows: [{ key: 'account_created', unlockedAt: new Date(), seenAt: new Date() }],
      lessons: {
        reviews: { 'a#0': waiting, 'b#1': { step: 1, due: '2026-11-01', seen: '2026-10-29' } },
      },
    });
    const res = await service.build('u1');
    expect(find(res, 'review_passed').done).toBe(true);
    expect(createMany.mock.calls[0]![0].data).toContainEqual(
      expect.objectContaining({ key: 'review_passed', seenAt: null }),
    );
    expect(res.unseen).toContain('review_passed');
  });

  it('ignores a review the browser stored out of shape', async () => {
    const { service } = makeService({ lessons: { reviews: { 'a#0': { step: 2 } } } });
    const res = await service.build('u1');
    expect(find(res, 'review_passed').done).toBe(true); // nothing valid to review
  });

  it('earns the Journey and cushion lines from what the reader typed', async () => {
    const before = await makeService({}).service.build('u1');
    expect(find(before, 'life_event').done).toBe(false);
    expect(find(before, 'cushion_set').done).toBe(false);

    const after = await makeService({ counts: { lifeEvents: 1, cushions: 1 } }).service.build('u1');
    expect(find(after, 'life_event').done).toBe(true);
    expect(find(after, 'cushion_set').done).toBe(true);
  });

  it('reopens a closed tier when a criterion is added to it', async () => {
    // Every tier-2 line on file but the two new derived ones, which the reader has not met.
    const rows = ACHIEVEMENTS.filter(
      (a) => a.tier <= 2 && !['life_event', 'review_passed'].includes(a.key),
    ).map((a) => ({ key: a.key, unlockedAt: new Date(), seenAt: new Date() }));
    const res = await makeService({ daysOld: 400, rows }).service.build('u1');

    expect(res.tiers.find((t) => t.tier === 2)).toMatchObject({
      complete: false,
      done: 8,
      total: 9,
    });
    expect(res.reachedTier).toBe(1);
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
    // that must not fire a dozen celebrations. `daysOld` is what makes this reader
    // existing rather than new: an account registered a minute ago goes down the other
    // branch on purpose, and its own case lives in fresh-account-signals.test.ts.
    const { service, createMany } = makeService({
      daysOld: 400,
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
    // A reader who has been here before: the welcome is on file and seen, which is what
    // says a read has already happened. A signal row alone does not say that, since
    // `record` can write one before the first read.
    const { service, createMany } = makeService({
      daysOld: 400,
      counts: { accounts: 1 },
      rows: [
        { key: 'account_created', unlockedAt: new Date(), seenAt: new Date() },
        { key: 'theme_picked', unlockedAt: new Date(), seenAt: new Date() },
      ],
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

  it('ignores signals from the demo account, the export route included', async () => {
    const { service, upsert } = makeService({ isDemo: true });
    await service.record('demo', 'tool_used');
    // `POST /data/export` is the one non-safe route `ReadOnlyGuard` lets the
    // demonstration through, and this is the claim that makes it safe to: the write
    // waiting on the other side of it never happens. Its docblock says so; this is
    // where that sentence is checked.
    await service.record('demo', 'data_exported');
    expect(upsert).not.toHaveBeenCalled();
  });
});

/**
 * An achievement once earned is never taken back.
 *
 * The progression describes the reader's history and not the state of their account. The
 * cases below are the ones where that state becomes false again afterwards, and where a
 * criterion re-evaluated on every read would untick a line already celebrated, which
 * reads as a punishment for a legitimate gesture.
 */
describe('an achievement once earned is never lost', () => {
  const earned = (key: string) => [
    { key, unlockedAt: new Date('2026-01-01T10:00:00.000Z'), seenAt: new Date() },
  ];

  it('keeps "first account" when the reader deletes every account', async () => {
    const { service } = makeService({ counts: { accounts: 0 }, rows: earned('first_account') });
    const res = await service.build('u1');

    expect(find(res, 'first_account').done).toBe(true);
    // And the date stays the day it happened, not the day of this read.
    expect(find(res, 'first_account').unlockedAt).toBe('2026-01-01T10:00:00.000Z');
  });

  it('keeps "2FA enabled" when the reader turns 2FA off', async () => {
    const { service } = makeService({ totpEnabled: false, rows: earned('totp_enabled') });
    expect(find(await service.build('u1'), 'totp_enabled').done).toBe(true);
  });

  it('keeps a counted milestone when the counter falls back under the target', async () => {
    // An import of uncategorized operations brings the percentage back down.
    const { service } = makeService({
      counts: { transactions: 100, categorizedTransactions: 20 },
      rows: earned('categorized_80'),
    });
    const line = find(await service.build('u1'), 'categorized_80');

    expect(line.done).toBe(true);
    // The counter itself does not lie: it says where the account stands today.
    expect(line.current).toBe(20);
    expect(line.target).toBe(80);
  });

  it('does not celebrate the same milestone twice, regained and lost again', async () => {
    const { service, createMany } = makeService({
      counts: { accounts: 0 },
      // The only two lines this empty account could carry, already earned.
      rows: [...earned('account_created'), ...earned('first_account')],
    });
    const res = await service.build('u1');

    // Nothing new is written, so nothing new is announced.
    expect(createMany).not.toHaveBeenCalled();
    expect(res.unseen).toEqual([]);
  });

  it('starting over is the only gesture that empties the list', async () => {
    // And what the reset does not give back, it does not give back: a criterion that is
    // no longer true really goes, which is the reason for the confirmation.
    const { service } = makeService({ counts: { accounts: 0 }, rows: [] });
    const res = await service.build('u1');

    expect(find(res, 'first_account').done).toBe(false);
    expect(find(res, 'account_created').done).toBe(true);
  });

  // What the reset leaves standing is a promise too: the course criteria are signals, but
  // the progress that made them reported lives in its own row, which only
  // DELETE /course/progress empties. Holding that negative means watching the whole Prisma
  // surface and not only the call that is expected.
  it('clears the unlocks and nothing else, least of all the course progress', async () => {
    const touched = new Set<string>();
    const deleteMany = vi.fn().mockResolvedValue({ count: 7 });
    // The course row is served and not merely absent: if this method ever empties it too,
    // the failure has to name the model it touched rather than trip over an undefined.
    const prisma = {
      userAchievement: { deleteMany },
      courseProgress: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const watched = new Proxy(prisma, {
      get(target, key: string) {
        touched.add(key);
        return target[key as keyof typeof prisma];
      },
    });
    const service = new AchievementsService(watched as never);

    expect(await service.reset('u1')).toEqual({ cleared: 7 });
    expect(deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    // courseProgress is absent from this list, and that is the whole subject.
    expect([...touched].sort()).toEqual(['userAchievement']);
  });
});

describe('registry', () => {
  it('holds four tiers of unique keys, none of them countable and yes/no at once by accident', () => {
    const keys = ACHIEVEMENTS.map((a) => a.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(ACHIEVEMENTS.map((a) => a.tier))).toEqual(new Set([1, 2, 3, 4]));
    // Signals are exactly the criteria with no way to derive them.
    expect([...SIGNAL_KEYS].every((k) => ACHIEVEMENTS.some((a) => a.key === k))).toBe(true);
    // Progression.tsx and the docs name these sizes.
    expect([1, 2, 3, 4].map((t) => ACHIEVEMENTS.filter((a) => a.tier === t).length)).toEqual([
      7, 9, 7, 4,
    ]);
    expect(SIGNAL_KEYS.has('review_passed')).toBe(false);
  });
});
