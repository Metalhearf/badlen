import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { AchievementsService } from './achievements.service';
import { SIGNAL_KEYS } from './registry';

/**
 * The ten signals walked on a genuinely new account, against a real PostgreSQL.
 *
 * The doubles next door prove the shape of the answer; they cannot prove the two things
 * that only the database decides. `record` reaches for `userId_key`, a composite unique
 * that exists in the schema and nowhere in a double, and it upserts rather than inserts
 * precisely so a fact reported twice keeps its first date. And `unlockedAt` is a column
 * default, not something the service passes: a double that fabricates the row cannot
 * tell a working default from a missing one.
 *
 * Skipped unless `LIVE_DB_URL` is set, since it needs a database of its own that it may
 * write to. From the repository root, with a spare port and a container name of your
 * own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-signals -e POSTGRES_USER=sg -e POSTGRES_PASSWORD=sg \
 *     -e POSTGRES_DB=sg -p 55434:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://sg:sg@127.0.0.1:55434/sg?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/achievements/signals.live.test.ts
 *
 *   docker rm -fv badlen-db-signals
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

describe.skipIf(!LIVE_DB_URL)('the signals against a real database', () => {
  let prisma: PrismaClient;
  let service: AchievementsService;
  let userId: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL! }) });
    service = new AchievementsService(prisma as unknown as PrismaService);
    const user = await prisma.user.create({
      data: {
        email: `signals-${Date.now()}@example.test`,
        username: `signals${Date.now()}`,
        passwordHash: 'x',
      },
    });
    userId = user.id;
  });

  afterAll(async () => {
    if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    await prisma?.$disconnect();
  });

  it('a fresh account is congratulated for its first milestone on the first read', async () => {
    const first = await service.build(userId);
    // Only "you are here" is earned, and on an account registered a second ago it is
    // dated and left unseen: it is the one celebration that means something on day one,
    // and dating it must not silence it in the same breath. `review_passed` is shown met
    // with no missed question, and never banked.
    expect(first.unseen).toEqual(['account_created']);
    expect(first.done).toBe(2);
    const rows = await prisma.userAchievement.findMany({ where: { userId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.seenAt).toBe(null);

    // Shown once, then quiet, like every other card.
    await service.markSeen(userId, first.unseen);
    expect((await service.build(userId)).unseen).toEqual([]);
  });

  /**
   * The other side of the same branch, and the reason the branch exists: a reader whose
   * data predates this list must not be greeted by it. Only the registration date can
   * tell this account from the one above, since both start with an empty table.
   */
  it('an old account read for the first time gets no burst', async () => {
    const stamp = Date.now();
    const old = await prisma.user.create({
      data: {
        email: `old-${stamp}@example.test`,
        username: `old${stamp}`,
        passwordHash: 'x',
        createdAt: new Date(stamp - 400 * 86_400_000),
        // Two more criteria satisfied by data that was already there, which is what a
        // burst is made of: an account, and an account carrying a balance.
        accounts: {
          create: {
            name: 'Livret',
            type: 'livret_a',
            manualBalances: {
              create: { date: new Date(stamp - 300 * 86_400_000), balance: '5000' },
            },
          },
        },
      },
    });

    const first = await service.build(old.id);

    expect(first.unseen).toEqual([]);
    expect(first.done).toBeGreaterThan(1);
    const rows = await prisma.userAchievement.findMany({ where: { userId: old.id } });

    // What the first read finds is banked, and banked already seen, so not one of it
    // can raise a card afterwards. Everything it finds, that is, except the criteria
    // met only because this reader has nothing to do about them: the sole account here
    // is a livret, whose opening date the application never reads, so
    // `accounts_opened_at` is shown as met and deliberately left off the file
    // (`nothingToDo`, in the registry). Leaving it unbanked is what lets the line be
    // asked for again on the day a PEA, a contract or a loan arrives, and it is the
    // reason this is a comparison of keys rather than of `first.done` against a count.
    const doneKeys = first.tiers
      .flatMap((t) => t.achievements)
      .filter((a) => a.done)
      .map((a) => a.key);
    // The fixture is built so that branch is walked; if the livret ever became a type
    // carrying an opening date, this account would have none and the criterion would
    // simply be undone, quietly costing the test its subject.
    expect(doneKeys).toContain('accounts_opened_at');
    // `review_passed` is the same case: no question missed, nothing to review.
    const unbanked = ['accounts_opened_at', 'review_passed'];
    expect(new Set(rows.map((r) => r.key))).toEqual(
      new Set(doneKeys.filter((key) => !unbanked.includes(key))),
    );
    expect(rows.every((r) => r.seenAt !== null)).toBe(true);

    await prisma.user.delete({ where: { id: old.id } });
  });

  /**
   * The second failure question 52 names. `record` writes a row before `build` has ever
   * run when the reader picks a theme on their way in, and a first read that counted rows
   * took that one row as proof of an earlier read and let the whole burst through. Only
   * `build` writes a derived key, so that is what the question now asks.
   */
  it('does not restart the burst when a signal arrives before the very first read', async () => {
    const stamp = Date.now();
    const old = await prisma.user.create({
      data: {
        email: `theme-${stamp}@example.test`,
        username: `theme${stamp}`,
        passwordHash: 'x',
        createdAt: new Date(stamp - 400 * 86_400_000),
        accounts: { create: { name: 'PEA', type: 'pea' } },
      },
    });

    await service.record(old.id, 'theme_picked');
    const first = await service.build(old.id);

    // The theme was picked a second ago and is announced; the past the same read
    // discovers is not.
    expect(first.unseen).toEqual(['theme_picked']);
    expect(first.done).toBeGreaterThan(1);

    await prisma.user.delete({ where: { id: old.id } });
  });

  it('every signal is reported, earned, announced once, and keeps its date', async () => {
    for (const key of [...SIGNAL_KEYS].sort()) {
      await service.record(userId, key);

      const row = await prisma.userAchievement.findUniqueOrThrow({
        where: { userId_key: { userId, key } },
      });
      // `unlockedAt` is a column default: the service never passes it.
      expect(row.unlockedAt, key).toBeInstanceOf(Date);
      expect(row.seenAt, key).toBe(null);

      const res = await service.build(userId);
      expect(res.unseen, key).toEqual([key]);
      expect(res.tiers.flatMap((t) => t.achievements).find((a) => a.key === key)!.done).toBe(true);

      await service.markSeen(userId, res.unseen);
      expect((await service.build(userId)).unseen, key).toEqual([]);

      // Reported again: the upsert keeps the first date rather than restarting it.
      await service.record(userId, key);
      const again = await prisma.userAchievement.findUniqueOrThrow({
        where: { userId_key: { userId, key } },
      });
      expect(again.unlockedAt.getTime(), key).toBe(row.unlockedAt.getTime());
      expect((await service.build(userId)).unseen, key).toEqual([]);
    }

    const stored = await prisma.userAchievement.findMany({ where: { userId } });
    expect(stored.filter((r) => SIGNAL_KEYS.has(r.key))).toHaveLength(SIGNAL_KEYS.size);
  });

  it("the reset clears the reader's table and nothing else", async () => {
    const other = await prisma.user.create({
      data: {
        email: `keep-${Date.now()}@example.test`,
        username: `keep${Date.now()}`,
        passwordHash: 'x',
      },
    });
    await service.record(other.id, 'tool_used');

    const { cleared } = await service.reset(userId);
    expect(cleared).toBeGreaterThanOrEqual(SIGNAL_KEYS.size);
    expect(await prisma.userAchievement.count({ where: { userId } })).toBe(0);
    expect(await prisma.userAchievement.count({ where: { userId: other.id } })).toBe(1);

    await prisma.user.delete({ where: { id: other.id } });
  });
});
