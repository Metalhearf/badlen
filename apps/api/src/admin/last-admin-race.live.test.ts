import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { AdminService } from './admin.service';

/**
 * Two administrators demoting each other at the same instant: each counted two, each
 * wrote, and the instance kept none until the next boot. Only a real PostgreSQL can say
 * whether the count and the write are one step.
 *
 * Ignored until `LIVE_DB_URL` is set, since it writes: `PG_PORT=<free> pnpm live`.
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

let prisma: PrismaClient;
let admin: AdminService;
const users: string[] = [];

beforeAll(() => {
  if (!LIVE_DB_URL) return;
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
  admin = new AdminService(
    prisma as unknown as PrismaService,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
});

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

const realAdmins = () => prisma.user.count({ where: { role: 'admin', isDemo: false } });

describe.skipIf(!LIVE_DB_URL)('the last administrator, under two demotions at once', () => {
  it('keeps one, whichever demotion lands first', async () => {
    for (let round = 0; round < 10; round++) {
      const [a, b] = await Promise.all(
        ['a', 'b'].map((who) =>
          prisma.user.create({
            data: {
              email: `race-${who}-${process.pid}-${round}@example.test`,
              username: `race${who}${process.pid}r${round}`,
              passwordHash: 'x',
              role: 'admin',
            },
          }),
        ),
      );
      users.push(a!.id, b!.id);
      // Anyone else's administrator would make both demotions legitimate.
      expect(await realAdmins()).toBe(2);

      const outcomes = await Promise.allSettled([
        admin.setRole(a!.id, b!.id, 'user'),
        admin.setRole(b!.id, a!.id, 'user'),
      ]);

      expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
      expect(await realAdmins()).toBe(1);
      await prisma.user.deleteMany({ where: { id: { in: [a!.id, b!.id] } } });
    }
  });
});
