import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from 'pg';
import { all } from '@prisma/orm-postgres/orm-client';
import { openDatabase, type Db } from '../prisma/db';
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

let db: Db;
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
  db = openDatabase(url.toString());
  auth = new AuthService(db, {} as never, {} as never, {} as never, {} as never);
}, 60_000);

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  await db?.close();
  await admin(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
});

describe.skipIf(!LIVE_DB_URL)('the first account on a fresh instance', () => {
  it('makes one administrator, however many sign up at once', async () => {
    for (let round = 0; round < 5; round++) {
      await db.orm.public.User.where(all()).deleteAll();
      await Promise.all(
        ['a', 'b', 'c'].map((who) =>
          auth.register({
            email: `first-${who}-${round}@example.test`,
            username: `first${who}${round}`,
            password: 'violet-harbour-quietly-ninety-lanterns',
          }),
        ),
      );
      const admins = await db.orm.public.User.where({ role: 'admin' }).aggregate((a) => ({
        n: a.count(),
      }));
      expect(admins.n).toBe(1);
    }
  }, 60_000);
});
