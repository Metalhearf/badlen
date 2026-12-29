import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { applyMigrations } from './migrator';

/**
 * The guard the runtime image rests on: that migrate.ts brings a database up to date with
 * the same schema `prisma db migrate` builds, and that it adopts a database the older
 * migration history left behind without touching its schema.
 *
 * Three databases of its own, created on the server LIVE_DB_URL names rather than in it:
 * every other live suite gets a database `prisma db migrate` has already prepared, and
 * these need to start empty.
 *
 * Ignored until `LIVE_DB_URL` is set. From the repository root, with a free port and a
 * container of your own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-migrator -e POSTGRES_USER=mg -e POSTGRES_PASSWORD=mg \
 *     -e POSTGRES_DB=mg -p 55487:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://mg:mg@127.0.0.1:55487/mg?schema=public'
 *   cd apps/api
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/prisma/migrator.live.test.ts
 *
 *   docker rm -fv badlen-db-migrator
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;
const API_DIR = join(__dirname, '..', '..');
// Every migration on disk is applied to an empty database, however many the history holds.
const MIGRATIONS = readdirSync(join(API_DIR, 'migrations', 'app'), { withFileTypes: true }).filter(
  (e) => e.isDirectory() && e.name !== 'refs',
).length;

const stamp = `migrator_${process.pid}_${Date.now()}`;
const BY_CLI = `${stamp}_cli`;
const BY_US = `${stamp}_own`;
const ADOPTED = `${stamp}_adopted`;
const made: string[] = [];

function urlFor(database: string): string {
  const url = new URL(LIVE_DB_URL as string);
  url.pathname = `/${database}`;
  return url.toString();
}

async function withClient<T>(url: string, fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

function prisma(url: string, ...args: string[]): { status: number | null; output: string } {
  const res = spawnSync('pnpm', ['exec', 'prisma', ...args], {
    cwd: API_DIR,
    env: { ...process.env, DATABASE_URL: url },
    encoding: 'utf8',
  });
  return { status: res.status, output: `${res.stdout ?? ''}${res.stderr ?? ''}` };
}

/** Every column, index and constraint of the public schema, as the catalogue describes them. */
async function shape(url: string): Promise<string[]> {
  return withClient(url, async (client) => {
    const { rows } = await client.query<{ line: string }>(
      `SELECT table_name || '.' || column_name || ' ' || data_type ||
              coalesce('(' || character_maximum_length || ')', '') || ' ' ||
              is_nullable || ' ' || coalesce(column_default, '-') AS line
         FROM information_schema.columns
        WHERE table_schema = 'public'
       UNION ALL
       SELECT 'index ' || indexdef FROM pg_indexes WHERE schemaname = 'public'
       UNION ALL
       SELECT 'constraint ' || conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid)
         FROM pg_constraint WHERE connamespace = 'public'::regnamespace
       ORDER BY line`,
    );
    return rows.map((row) => row.line);
  });
}

beforeAll(async () => {
  if (!LIVE_DB_URL) return;
  await withClient(LIVE_DB_URL, async (client) => {
    for (const database of [BY_CLI, BY_US, ADOPTED]) {
      await client.query(`CREATE DATABASE "${database}"`);
      made.push(database);
    }
  });
}, 60_000);

afterAll(async () => {
  if (!LIVE_DB_URL || made.length === 0) return;
  await withClient(LIVE_DB_URL, async (client) => {
    for (const database of made) {
      await client.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    }
  });
}, 60_000);

describe.skipIf(!LIVE_DB_URL)('migrating without the CLI', () => {
  it('builds the schema `prisma db migrate` builds, and the CLI verifies it', async () => {
    expect(prisma(urlFor(BY_CLI), 'db', 'migrate').status).toBe(0);

    expect(await applyMigrations(urlFor(BY_US))).toBe(MIGRATIONS);

    expect(await shape(urlFor(BY_US))).toEqual(await shape(urlFor(BY_CLI)));
    const verify = prisma(urlFor(BY_US), 'db', 'verify');
    expect(verify.output).toContain('match the contract');
    expect(verify.status).toBe(0);
  }, 180_000);

  it('applies nothing the second time it runs', async () => {
    expect(await applyMigrations(urlFor(BY_US))).toBe(0);
  }, 60_000);

  it('adopts a database holding the schema without the migration engine bookkeeping', async () => {
    expect(prisma(urlFor(ADOPTED), 'db', 'migrate').status).toBe(0);
    await withClient(urlFor(ADOPTED), (client) => client.query('DROP SCHEMA prisma CASCADE'));
    const before = await shape(urlFor(ADOPTED));

    expect(await applyMigrations(urlFor(ADOPTED))).toBe(MIGRATIONS);

    expect(await shape(urlFor(ADOPTED))).toEqual(before);
    expect(prisma(urlFor(ADOPTED), 'db', 'verify').status).toBe(0);
  }, 180_000);
});
