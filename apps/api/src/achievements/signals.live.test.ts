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

describe.skipIf(!LIVE_DB_URL)('les signaux contre une vraie base', () => {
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

  it('un compte neuf ne celebre rien a sa premiere lecture', async () => {
    const first = await service.build(userId);
    expect(first.unseen).toEqual([]);
    // Only "you are here" is earned, and it is dated and marked seen in one go.
    expect(first.done).toBe(1);
    const rows = await prisma.userAchievement.findMany({ where: { userId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.seenAt).not.toBe(null);
  });

  it('chaque signal se rapporte, s acquiert, s annonce une fois, et garde sa date', async () => {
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

  it('la remise a zero efface la table du lecteur et rien d autre', async () => {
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
