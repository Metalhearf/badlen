import { describe, it, expect } from 'vitest';
import { emptyDatabase } from '../common/test-db';
import { AchievementsService, type AchievementsResponse } from './achievements.service';
import { ACHIEVEMENTS, SIGNAL_KEYS } from './registry';

const DAY_MS = 86_400_000;

interface WorldCounts {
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

/** The types whose opening date the application reads, in the order the accounts take them. */
const DATED_TYPES = ['loan', 'pea', 'av'];

/**
 * Builds the service over a database holding exactly what `counts` says, so each count
 * the criteria read comes out at that number, and `rows` stands for the achievements
 * already stored (the signal-based ones). The reader is `u1`, or `demo` for the demo
 * account.
 *
 * Accounts are laid out so that a query dropping a filter counts something else: the
 * open accounts past the dated types are undated current accounts and savings, and the
 * archived ones are undated PEAs. The first `valuedAccounts` carry a stated balance, and
 * the operations sit on the first account, the first `categorizedTransactions` filed.
 */
async function makeService(opts: {
  counts?: WorldCounts;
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
  const { db, seed, sql, statements } = await emptyDatabase();
  const userId = opts.isDemo ? 'demo' : 'u1';
  await seed('User', [
    {
      id: userId,
      email: `${userId}@example.test`,
      username: userId,
      passwordHash: 'x',
      isDemo: opts.isDemo ?? false,
      createdAt: new Date(Date.now() - (opts.daysOld ?? 0) * DAY_MS),
      investorProfile: opts.investorProfile ?? null,
      totpEnabled: opts.totpEnabled ?? false,
    },
  ]);

  const accounts = c.accounts ?? 0;
  const open = c.openAccounts ?? accounts;
  const needing = c.accountsNeedingOpenedAt ?? 0;
  const missing = c.accountsMissingOpenedAt ?? 0;
  const ids = Array.from({ length: accounts }, (_, i) => `acc-${i}`);
  await seed(
    'Account',
    ids.map((id, i) => ({
      id,
      userId,
      name: id,
      type: i >= open ? 'pea' : i < needing ? DATED_TYPES[i % 3] : i % 2 ? 'savings' : 'checking',
      archivedAt: i >= open ? new Date('2026-01-01') : null,
      openedAt: i < open && i < needing && i >= missing ? new Date('2020-01-01') : null,
    })),
  );
  await seed(
    'ManualBalance',
    ids
      .slice(0, c.valuedAccounts ?? 0)
      .map((accountId) => ({ accountId, date: new Date('2026-01-01'), balance: '100' })),
  );

  await seed('Category', [{ id: 'filed', userId, name: 'Filed' }]);
  await seed(
    'Category',
    Array.from({ length: c.subCategories ?? 0 }, (_, i) => ({
      userId,
      name: `Mine ${i}`,
      parentId: 'filed',
    })),
  );
  await seed(
    'CategoryRule',
    Array.from({ length: c.categoryRules ?? 0 }, (_, i) => ({
      userId,
      pattern: `rule ${i}`,
      categoryId: 'filed',
    })),
  );
  const transactions = c.transactions ?? 0;
  if (transactions > 0) {
    if (!accounts) throw new Error('Operations sit on an account: give the world one.');
    await sql(
      `INSERT INTO "Transaction" (id, "accountId", date, amount, label, "searchText", "dedupHash", "categoryId")
       SELECT 'tx-' || i, $1, now(), 1, 'op', 'op', 'h' || i, CASE WHEN i <= $3::int THEN 'filed' END
       FROM generate_series(1, $2::int) AS i`,
      [ids[0], transactions, c.categorizedTransactions ?? 0],
    );
  }

  await seed(
    'LifeEvent',
    Array.from({ length: c.lifeEvents ?? 0 }, () => ({
      userId,
      type: 'family.child_birth',
      startsOn: new Date('2025-06-01'),
    })),
  );
  await seed(
    'Goal',
    Array.from({ length: c.cushions ?? 0 }, () => ({
      userId,
      kind: 'cushion',
      name: 'Cushion',
      targetAmount: '5000',
    })),
  );
  await seed(
    'NetWorthSnapshot',
    [opts.historyFrom, opts.historyTo]
      .filter((date): date is Date => !!date)
      .map((date) => ({ userId, date, gross: '0', liabilities: '0', net: '0' })),
  );
  if (opts.lessons !== undefined) {
    await seed('CourseProgress', [{ userId, lessons: opts.lessons }]);
  }
  await seed(
    'UserAchievement',
    (opts.rows ?? []).map((r) => ({ userId, ...r })),
  );

  const before = new Set((opts.rows ?? []).map((r) => r.key));
  return {
    service: new AchievementsService(db),
    sql,
    /** The achievement rows this world did not start with. */
    written: async () =>
      (
        await sql<{ key: string; seenAt: Date | null }>(
          `SELECT key, "seenAt" FROM "UserAchievement" WHERE "userId" = $1 ORDER BY key`,
          [userId],
        )
      ).filter((r) => !before.has(r.key)),
    /** The writes the client sent, of any kind and to any table. */
    writes: () => statements().filter((s) => /\b(INSERT INTO|UPDATE|DELETE FROM)\b/i.test(s)),
  };
}

const find = (res: AchievementsResponse, key: string) =>
  res.tiers.flatMap((t) => t.achievements).find((a) => a.key === key)!;

describe('AchievementsService', () => {
  it('gives a brand-new user only the account they just created', async () => {
    const { service } = await makeService({});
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
    const { service } = await makeService({ totpEnabled: true });
    const res = await service.build('u1');

    expect(find(res, 'totp_enabled').done).toBe(true);
    expect(res.reachedTier).toBe(0);
    expect(res.tiers.find((t) => t.tier === 3)!.open).toBe(false);
  });

  it('lets the reader past tier 1 with only the cosmetic theme step left', async () => {
    const rows = ACHIEVEMENTS.filter((a) => a.tier === 1 && a.key !== 'theme_picked').map((a) => ({
      key: a.key,
      unlockedAt: new Date(),
      seenAt: new Date(),
    }));
    const res = await (await makeService({ rows })).service.build('u1');

    expect(find(res, 'theme_picked')).toMatchObject({ done: false, cosmetic: true });
    expect(res.reachedTier).toBe(1);
  });

  it('reports progress on countable criteria and closes them at the target', async () => {
    const { service } = await makeService({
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
    const { service } = await makeService({ counts: { transactions: 0 } });
    const res = await service.build('u1');
    expect(find(res, 'categorized_80')).toMatchObject({ current: 0, done: false });
  });

  it('counts reconstructed history, not just time since sign-up', async () => {
    // Five years of net-worth points on record on day one, which is what the
    // reconstruction produces for a line dated five years back: that history is
    // real, the chart draws it, and the milestones acknowledge it.
    const { service } = await makeService({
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
    const { service } = await makeService({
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
    const withAccounts = await makeService({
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
    // the three types and leave the archived accounts out. The world holds what a `where`
    // that had dropped either filter would count, undated current accounts and an
    // archived undated PEA, so 2 out of 3 is only reached through both.
    const undated = await withAccounts.sql<{ type: string; archived: boolean }>(
      `SELECT type, "archivedAt" IS NOT NULL AS archived FROM "Account" WHERE "openedAt" IS NULL`,
    );
    expect(undated).toContainEqual({ type: 'checking', archived: false });
    expect(undated).toContainEqual({ type: 'pea', archived: true });
  });

  it('ticks the line for a reader who owns no account whose date it reads, without banking it', async () => {
    // A current account and a passbook, both dated by nothing. There is no date to ask
    // for, so the criterion is met, and the bar is left off rather than shown at 0/0.
    // Requiring one of the three types would be a criterion satisfied by opening a
    // product, which is the one thing this list never asks for.
    const { service, written } = await makeService({ counts: { accounts: 2, openAccounts: 2 } });
    const res = await service.build('u1');

    expect(find(res, 'accounts_opened_at').done).toBe(true);
    expect(find(res, 'accounts_opened_at').target).toBeUndefined();

    // And it is not written down. Banking it here is what put a tick beside "date your
    // PEA, life-insurance and loan accounts" on an account holding one undated loan:
    // the line was taken for good on the first current account, months before the loan
    // arrived, and no revocation could ever give it back. Nothing is revoked by leaving
    // it off the file, because nothing was ever done to earn it.
    const banked = (await written()).map((r) => r.key);
    expect(banked).not.toContain('accounts_opened_at');
    expect(banked).toContain('account_created');
  });

  it('asks the line again on the day the reader owns something to date', async () => {
    // The same reader, one undated loan later. Nothing was banked, so the line goes back
    // to being asked for rather than sitting ticked over an undated loan.
    const { service } = await makeService({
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
    const { service } = await makeService({});
    const res = await service.build('u1');

    expect(find(res, 'accounts_opened_at').done).toBe(false);
  });

  it('keeps the opening-date line for a reader who earned it under the wider rule', async () => {
    // Q53, no revocation: the narrowing can only ever make this easier, but the reader
    // whose eight dated accounts earned the old line still holds it on the day one of
    // them is archived or its date is cleared. The stored row answers, not the count.
    const { service } = await makeService({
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
    const { service, written } = await makeService({
      lessons: { done: ['a'], answers: {}, reviews: {} },
    });
    const res = await service.build('u1');

    expect(find(res, 'review_passed').done).toBe(true);
    const banked = (await written()).map((r) => r.key);
    expect(banked).not.toContain('review_passed');
  });

  it('asks for the review while a missed question waits, and earns it on a right answer', async () => {
    const waiting = { step: 0, due: '2026-10-29' };
    const asked = await (
      await makeService({ lessons: { reviews: { 'a#0': waiting } } })
    ).service.build('u1');
    expect(find(asked, 'review_passed').done).toBe(false);

    const { service, written } = await makeService({
      daysOld: 400,
      rows: [{ key: 'account_created', unlockedAt: new Date(), seenAt: new Date() }],
      lessons: {
        reviews: { 'a#0': waiting, 'b#1': { step: 1, due: '2026-11-01', seen: '2026-10-29' } },
      },
    });
    const res = await service.build('u1');
    expect(find(res, 'review_passed').done).toBe(true);
    expect(await written()).toContainEqual({ key: 'review_passed', seenAt: null });
    expect(res.unseen).toContain('review_passed');
  });

  it('ignores a review the browser stored out of shape', async () => {
    const { service } = await makeService({ lessons: { reviews: { 'a#0': { step: 2 } } } });
    const res = await service.build('u1');
    expect(find(res, 'review_passed').done).toBe(true); // nothing valid to review
  });

  it('earns the Journey and cushion lines from what the reader typed', async () => {
    const before = await (await makeService({})).service.build('u1');
    expect(find(before, 'life_event').done).toBe(false);
    expect(find(before, 'cushion_set').done).toBe(false);

    const after = await (
      await makeService({ counts: { lifeEvents: 1, cushions: 1 } })
    ).service.build('u1');
    expect(find(after, 'life_event').done).toBe(true);
    expect(find(after, 'cushion_set').done).toBe(true);
  });

  it('reopens a closed tier when a criterion is added to it', async () => {
    // Every tier-2 line on file but the two new derived ones, which the reader has not met.
    const rows = ACHIEVEMENTS.filter(
      (a) => a.tier <= 2 && !['life_event', 'review_passed'].includes(a.key),
    ).map((a) => ({ key: a.key, unlockedAt: new Date(), seenAt: new Date() }));
    const res = await (await makeService({ daysOld: 400, rows })).service.build('u1');

    expect(res.tiers.find((t) => t.tier === 2)).toMatchObject({
      complete: false,
      done: 8,
      total: 9,
    });
    expect(res.reachedTier).toBe(1);
  });

  it('resolves signal criteria from what was reported, not from the data', async () => {
    const { service } = await makeService({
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
    const { service, written } = await makeService({
      daysOld: 400,
      counts: { accounts: 5, valuedAccounts: 5, transactions: 10, categorizedTransactions: 10 },
      totpEnabled: true,
    });
    const res = await service.build('u1');

    const rows = await written();
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.every((w) => w.seenAt !== null)).toBe(true);
    expect(res.unseen).toEqual([]);
  });

  it('announces later unlocks as unseen', async () => {
    // A reader who has been here before: the welcome is on file and seen, which is what
    // says a read has already happened. A signal row alone does not say that, since
    // `record` can write one before the first read.
    const { service, written } = await makeService({
      daysOld: 400,
      counts: { accounts: 1 },
      rows: [
        { key: 'account_created', unlockedAt: new Date(), seenAt: new Date() },
        { key: 'theme_picked', unlockedAt: new Date(), seenAt: new Date() },
      ],
    });
    const res = await service.build('u1');

    const rows = await written();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((w) => w.seenAt === null)).toBe(true);
    expect(res.unseen).toContain('first_account');
    expect(res.unseen).not.toContain('theme_picked');
  });

  it('judges the demo account on its seeded data, and writes nothing', async () => {
    // No pretending it earned everything: the same criteria are applied to the
    // seeded data, and nothing is stored because the account cannot be written to.
    const { service, writes } = await makeService({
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
    expect(writes()).toEqual([]);
  });

  it('refuses to hand out a derived unlock through the signal endpoint', async () => {
    const { service, written, writes } = await makeService({});
    await expect(service.record('u1', 'totp_enabled')).rejects.toThrow(/inconnu/);
    await expect(service.record('u1', 'nope')).rejects.toThrow(/inconnu/);
    expect(writes()).toEqual([]);

    await service.record('u1', 'tool_used');
    expect(writes()).toHaveLength(1);
    expect((await written()).map((r) => r.key)).toEqual(['tool_used']);
  });

  it('ignores signals from the demo account, the export route included', async () => {
    const { service, written, writes } = await makeService({ isDemo: true });
    await service.record('demo', 'tool_used');
    await service.record('demo', 'data_exported');
    expect(writes()).toEqual([]);
    expect(await written()).toEqual([]);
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
    const { service } = await makeService({
      counts: { accounts: 0 },
      rows: earned('first_account'),
    });
    const res = await service.build('u1');

    expect(find(res, 'first_account').done).toBe(true);
    // And the date stays the day it happened, not the day of this read.
    expect(find(res, 'first_account').unlockedAt).toBe('2026-01-01T10:00:00.000Z');
  });

  it('keeps "2FA enabled" when the reader turns 2FA off', async () => {
    const { service } = await makeService({ totpEnabled: false, rows: earned('totp_enabled') });
    expect(find(await service.build('u1'), 'totp_enabled').done).toBe(true);
  });

  it('keeps a counted milestone when the counter falls back under the target', async () => {
    // An import of uncategorized operations brings the percentage back down.
    const { service } = await makeService({
      counts: { accounts: 1, transactions: 100, categorizedTransactions: 20 },
      rows: earned('categorized_80'),
    });
    const line = find(await service.build('u1'), 'categorized_80');

    expect(line.done).toBe(true);
    // The counter itself does not lie: it says where the account stands today.
    expect(line.current).toBe(20);
    expect(line.target).toBe(80);
  });

  it('does not celebrate the same milestone twice, regained and lost again', async () => {
    const { service, writes } = await makeService({
      counts: { accounts: 0 },
      // The only two lines this empty account could carry, already earned.
      rows: [...earned('account_created'), ...earned('first_account')],
    });
    const res = await service.build('u1');

    // Nothing new is written, so nothing new is announced.
    expect(writes()).toEqual([]);
    expect(res.unseen).toEqual([]);
  });

  it('starting over is the only gesture that empties the list', async () => {
    // And what the reset does not give back, it does not give back: a criterion that is
    // no longer true really goes, which is the reason for the confirmation.
    const { service } = await makeService({ counts: { accounts: 0 }, rows: [] });
    const res = await service.build('u1');

    expect(find(res, 'first_account').done).toBe(false);
    expect(find(res, 'account_created').done).toBe(true);
  });

  // What the reset leaves standing is a promise too: the course criteria are signals, but
  // the progress that made them reported lives in its own row, which only
  // DELETE /course/progress empties. Holding that negative means watching every statement
  // sent and not only the one that is expected.
  it('clears the unlocks and nothing else, least of all the course progress', async () => {
    const { db, seed, sql, statements } = await emptyDatabase();
    await seed(
      'User',
      ['u1', 'u2'].map((id) => ({
        id,
        email: `${id}@example.test`,
        username: id,
        passwordHash: 'x',
      })),
    );
    await seed('UserAchievement', [
      ...ACHIEVEMENTS.slice(0, 7).map((a) => ({ userId: 'u1', key: a.key })),
      ...ACHIEVEMENTS.slice(0, 2).map((a) => ({ userId: 'u2', key: a.key })),
    ]);
    // The course row is there and not merely absent: if this method ever empties it too,
    // the row is gone and the statement that took it names its table.
    await seed('CourseProgress', [{ userId: 'u1', lessons: { done: ['a'] } }]);
    const service = new AchievementsService(db);

    expect(await service.reset('u1')).toEqual({ cleared: 7 });
    expect(await sql(`SELECT "userId" FROM "UserAchievement"`)).toEqual([
      { userId: 'u2' },
      { userId: 'u2' },
    ]);
    expect(await sql(`SELECT "userId" FROM "CourseProgress"`)).toEqual([{ userId: 'u1' }]);
    // CourseProgress is absent from what was sent, and that is the whole subject.
    expect(statements().every((s) => s.includes('"UserAchievement"'))).toBe(true);
    expect(statements().join('\n')).not.toContain('CourseProgress');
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
