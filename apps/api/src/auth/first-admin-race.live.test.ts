import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { applyMigrations } from '../prisma/migrator';
import { AuthService } from './auth.service';

/**
 * Two sign-ups on a fresh instance at the same instant: each counted no real user, and
 * both became administrator. The rule needs an empty instance, so this suite makes its
 * own database rather than sharing the one every other live suite writes to.
 *
 * Ignored until `LIVE_DB_URL` is set, since it writes: `PG_PORT=<free> pnpm live`.
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;
const DATABASE = `first_admin_${process.pid}_${Date.now()}`;

let prisma: PrismaClient;
let auth: AuthService;

async function admin(sql: string): Promise<void> {
  const client = new Client({ connectionString: LIVE_DB_URL });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  if (!LIVE_DB_URL) return;
  await admin(`CREATE DATABASE "${DATABASE}"`);
  const url = new URL(LIVE_DB_URL);
  url.pathname = `/${DATABASE}`;
  await applyMigrations(url.toString());
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString() }) });
  auth = new AuthService(
    prisma as unknown as PrismaService,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
}, 60_000);

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  await prisma?.$disconnect();
  await admin(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
});

describe.skipIf(!LIVE_DB_URL)('the first account on a fresh instance', () => {
  it('makes one administrator, however many sign up at once', async () => {
    for (let round = 0; round < 5; round++) {
      await prisma.user.deleteMany();
      await Promise.all(
        ['a', 'b', 'c'].map((who) =>
          auth.register({
            email: `first-${who}-${round}@example.test`,
            username: `first${who}${round}`,
            password: 'violet-harbour-quietly-ninety-lanterns',
          }),
        ),
      );
      expect(await prisma.user.count({ where: { role: 'admin' } })).toBe(1);
    }
  }, 60_000);
});
