import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { BOOKKEEPING, SQUASHED, applyMigrations, carriedMigrations } from './migrator';

/**
 * The guard the runtime image rests on: that bringing a database up to date without the
 * Prisma CLI leaves exactly what the CLI would have left.
 *
 * The image used to carry that CLI for one command and paid over half its size for it
 * (Dockerfile.api says what that bought and what it cost). migrator.ts does the command's
 * work instead, and everything it does is an agreement with a tool it no longer ships
 * with: the name of the bookkeeping table, its columns, the checksum written into it,
 * the advisory lock taken around it. An agreement of that shape cannot be asserted from
 * a constant in the same file -- the constant would simply be wrong together with the
 * code. So it is measured: the real CLI migrates one empty database, migrator.ts
 * migrates another, and the two are compared column by column and row by row. The day a
 * release moves any of it, this file is what says so, months before a reader's
 * production database says it instead.
 *
 * The last test closes the loop the other way, and it is the net under the whole change:
 * the CLI is pointed at a database only migrator.ts has ever touched and has to read it,
 * agree with every checksum in it, and find nothing to do. That is the rollback -- put
 * the old image back, or run `migrate dev` from a checkout, and the CLI picks the
 * instance up where this left it. If migrator.ts ever has a fault nobody sees, nothing
 * has to be rebuilt to get away from it.
 *
 * Three databases of its own, created on the server LIVE_DB_URL names rather than in it:
 * every other live suite gets a database `prisma migrate deploy` has already prepared,
 * and this one needs them empty.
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

/** A name no other run of this file can collide with. */
const stamp = `migrator_${process.pid}_${Date.now()}`;
const BY_CLI = `${stamp}_cli`;
const BY_US = `${stamp}_own`;
const FOR_STATUS = `${stamp}_status`;
const OLD_US = `${stamp}_old_own`;
const OLD_CLI = `${stamp}_old_cli`;
const CASED = `${stamp}_cased`;
const made: string[] = [];

/** The same server, another database. */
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

/** `prisma migrate deploy`, the way CI and a developer run it. */
function cliDeploy(url: string): { status: number | null; output: string } {
  const res = spawnSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    cwd: API_DIR,
    env: { ...process.env, DATABASE_URL: url },
    encoding: 'utf8',
  });
  return { status: res.status, output: `${res.stdout ?? ''}${res.stderr ?? ''}` };
}

function cliStatus(url: string): { status: number | null; output: string } {
  return cli(url, 'migrate', 'status');
}

function cli(url: string, ...args: string[]): { status: number | null; output: string } {
  const res = spawnSync('pnpm', ['exec', 'prisma', ...args], {
    cwd: API_DIR,
    env: { ...process.env, DATABASE_URL: url },
    encoding: 'utf8',
  });
  return { status: res.status, output: `${res.stdout ?? ''}${res.stderr ?? ''}` };
}

/** Every column of every table, as the catalogue describes them. */
async function shape(url: string): Promise<string[]> {
  return withClient(url, async (client) => {
    const { rows } = await client.query<{ line: string }>(
      `SELECT table_name || '.' || column_name || ' ' || data_type ||
              coalesce('(' || character_maximum_length || ')', '') || ' ' ||
              is_nullable || ' ' || coalesce(column_default, '-') AS line
         FROM information_schema.columns
        WHERE table_schema = 'public'
        ORDER BY table_name, column_name`,
    );
    // Columns alone would let a squash drop a UNIQUE or an ON DELETE CASCADE unseen.
    const { rows: rest } = await client.query<{ line: string }>(
      `SELECT 'index ' || indexdef AS line FROM pg_indexes WHERE schemaname = 'public'
       UNION ALL
       SELECT 'constraint ' || conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid)
         FROM pg_constraint WHERE connamespace = 'public'::regnamespace
       ORDER BY line`,
    );
    return [...rows, ...rest].map((row) => row.line);
  });
}

/** The bookkeeping rows, with the values that are a clock or a random id left out. */
async function bookkeeping(url: string): Promise<unknown[]> {
  return withClient(url, async (client) => {
    const { rows } = await client.query(
      `SELECT migration_name, checksum, applied_steps_count, logs, rolled_back_at,
              finished_at IS NOT NULL AS finished
         FROM "_prisma_migrations"
        ORDER BY started_at, migration_name`,
    );
    return rows;
  });
}

beforeAll(async () => {
  if (!LIVE_DB_URL) return;
  await withClient(LIVE_DB_URL, async (client) => {
    for (const database of [BY_CLI, BY_US, FOR_STATUS, OLD_US, OLD_CLI, CASED]) {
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
  it('leaves the same schema and the same bookkeeping as `prisma migrate deploy`', async () => {
    const cli = cliDeploy(urlFor(BY_CLI));
    expect(cli.output).toContain('migration');
    expect(cli.status).toBe(0);

    const applied = await applyMigrations(urlFor(BY_US));
    expect(applied).toBe(carriedMigrations().length);
    expect(applied).toBeGreaterThan(0);

    // The schema itself first: every table, column, type, nullability and default. This
    // is what says the whole file ran rather than its first statement.
    expect(await shape(urlFor(BY_US))).toEqual(await shape(urlFor(BY_CLI)));

    // Then the history, which is the half a schema comparison cannot see: the same
    // migrations, in the same order, with the same checksums, each counted as one
    // applied step and none carrying a log or a rollback.
    const theirs = await bookkeeping(urlFor(BY_CLI));
    expect(await bookkeeping(urlFor(BY_US))).toEqual(theirs);
    expect(theirs).toHaveLength(carriedMigrations().length);
  }, 180_000);

  it('applies nothing to a database the CLI has already migrated', async () => {
    expect(await applyMigrations(urlFor(BY_CLI))).toBe(0);
    expect(await bookkeeping(urlFor(BY_CLI))).toHaveLength(carriedMigrations().length);
  }, 60_000);

  it('applies nothing the second time it runs', async () => {
    expect(await applyMigrations(urlFor(BY_US))).toBe(0);
  }, 60_000);

  it('leaves a database the CLI reads, accepts and would migrate further', async () => {
    expect(await applyMigrations(urlFor(FOR_STATUS))).toBe(carriedMigrations().length);

    // Reads it: every row of the bookkeeping, every checksum in it.
    const status = cliStatus(urlFor(FOR_STATUS));
    expect(status.output).toContain('Database schema is up to date');
    expect(status.status).toBe(0);

    // And would carry on from it. This is the rollback itself: the command the older
    // image ran at start, against a database this one built, which must find nothing
    // pending rather than a history it cannot read.
    const deploy = cliDeploy(urlFor(FOR_STATUS));
    expect(deploy.output).toContain('No pending migrations');
    expect(deploy.status).toBe(0);
  }, 180_000);

  it('builds the bookkeeping table the CLI builds, column for column', async () => {
    const ours = (await shape(urlFor(BY_US))).filter((line) =>
      line.startsWith('_prisma_migrations.'),
    );
    // Named rather than left to the comparison above, because this one table is what
    // both tools write and what every other guarantee here rests on.
    expect(ours).toEqual(
      (await shape(urlFor(BY_CLI))).filter((line) => line.startsWith('_prisma_migrations.')),
    );
    expect(ours).toHaveLength(8);
  }, 60_000);

  /** A database as the 18 squashed migrations left it, a reader's row in it. */
  async function oldInstance(url: string): Promise<void> {
    await withClient(url, async (client) => {
      await client.query(BOOKKEEPING);
      for (const name of SQUASHED) {
        const sql = readFileSync(join(__dirname, 'pre-squash', name, 'migration.sql'));
        await client.query(sql.toString('utf8'));
        await client.query(
          `INSERT INTO "_prisma_migrations" (id, checksum, migration_name, finished_at, applied_steps_count)
           VALUES ($1, $2, $3, now(), 1)`,
          [randomUUID(), createHash('sha256').update(sql).digest('hex'), name],
        );
      }
      await client.query(
        `INSERT INTO "User" (id, email, username, "passwordHash", "updatedAt") VALUES ('u1', 'a@example.test', 'a', 'h', now())`,
      );
    });
  }

  const reader = (url: string) =>
    withClient(url, async (client) => (await client.query('SELECT * FROM "User"')).rows);

  it('adopts a database the squashed history built, once, touching no table or row', async () => {
    await oldInstance(urlFor(OLD_US));
    await oldInstance(urlFor(OLD_CLI));
    const before = await reader(urlFor(OLD_US));

    // Adopted, then whatever came after 0_init applied like on any other database.
    expect(await applyMigrations(urlFor(OLD_US))).toBe(carriedMigrations().length - 1);
    expect(await applyMigrations(urlFor(OLD_US))).toBe(0);

    // The documented adoption by hand, which this has to leave word for word.
    await withClient(urlFor(OLD_CLI), (client) => client.query('DELETE FROM "_prisma_migrations"'));
    expect(cli(urlFor(OLD_CLI), 'migrate', 'resolve', '--applied', '0_init').status).toBe(0);
    expect(cliDeploy(urlFor(OLD_CLI)).status).toBe(0);
    expect(await bookkeeping(urlFor(OLD_US))).toEqual(await bookkeeping(urlFor(OLD_CLI)));

    expect(await shape(urlFor(OLD_US))).toEqual(await shape(urlFor(BY_CLI)));
    expect(await reader(urlFor(OLD_US))).toEqual(before);
    expect(cliStatus(urlFor(OLD_US)).output).toContain('Database schema is up to date');
  }, 180_000);

  it('stops on two accounts that differ only by case, and lowercases once they no longer do', async () => {
    const url = urlFor(CASED);
    const LOWERCASE = '20261112120000_lowercase_emails';
    await withClient(url, async (client) => {
      await client.query(BOOKKEEPING);
      for (const { name, sql, checksum } of carriedMigrations().filter((m) => m.name < LOWERCASE)) {
        await client.query(sql);
        await client.query(
          `INSERT INTO "_prisma_migrations" (id, checksum, migration_name, finished_at, applied_steps_count)
           VALUES ($1, $2, $3, now(), 1)`,
          [randomUUID(), checksum, name],
        );
      }
      await client.query(
        `INSERT INTO "User" (id, email, username, "passwordHash", "updatedAt", "pendingEmail") VALUES
           ('u1', 'Ada@Example.test', 'ada', 'h', now(), NULL),
           ('u2', 'ada@example.TEST', 'lovelace', 'h', now(), NULL),
           ('u3', 'Grace@Example.test', 'grace', 'h', now(), 'Next@Example.test')`,
      );
      await client.query(
        `INSERT INTO "Relay" (id, "userId", "relativeName", "relativeEmail", "inviteTokenHash")
         VALUES ('r1', 'u3', 'Kin', 'Kin@Example.test', 'h')`,
      );
    });

    await expect(applyMigrations(url)).rejects.toThrow(
      'ada <Ada@Example.test>, lovelace <ada@example.TEST>',
    );
    const emails = (client: Client) =>
      client.query('SELECT email, "pendingEmail" FROM "User" ORDER BY id').then((r) => r.rows);
    expect(await withClient(url, emails)).toEqual([
      { email: 'Ada@Example.test', pendingEmail: null },
      { email: 'ada@example.TEST', pendingEmail: null },
      { email: 'Grace@Example.test', pendingEmail: 'Next@Example.test' },
    ]);

    // The operator settles it; the next start applies the migration it refused.
    await withClient(url, (client) =>
      client.query(`UPDATE "User" SET email = 'lovelace@example.test' WHERE id = 'u2'`),
    );
    const pending = carriedMigrations().filter((m) => m.name >= LOWERCASE).length;
    expect(await applyMigrations(url)).toBe(pending);
    expect(await withClient(url, emails)).toEqual([
      { email: 'ada@example.test', pendingEmail: null },
      { email: 'lovelace@example.test', pendingEmail: null },
      { email: 'grace@example.test', pendingEmail: 'next@example.test' },
    ]);
    const relay = await withClient(url, (client) =>
      client.query('SELECT "relativeEmail" FROM "Relay"'),
    );
    expect(relay.rows).toEqual([{ relativeEmail: 'kin@example.test' }]);
  }, 120_000);
});
