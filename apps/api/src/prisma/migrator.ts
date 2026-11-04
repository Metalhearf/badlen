/**
 * Applies the pending migrations, which the image does before it serves.
 *
 * This is the job `prisma migrate deploy` does, written here because the CLI that does
 * it cannot be carried alone: its entry point requires Prisma Studio's data layer on the
 * first line it runs, and Studio brings a charting stack, a WebAssembly database for
 * local development and a functional-programming runtime with it. Together they were
 * over half of the runtime image, for a command that reads one table, runs a few files
 * of SQL and writes a row. The CLI stays where it belongs, in the development install,
 * where `migrate dev` writes those files in the first place.
 *
 * What a migration run has to agree with that CLI about is the bookkeeping, since both
 * write it: the same table, the same columns, the same checksum, the same advisory lock,
 * the same refusals. None of that is asserted here, it is proved -- `migrator.live.test.ts`
 * runs the CLI into one database and this into another and compares the two -- so a
 * release that changes the format reddens a suite instead of quietly dividing an
 * instance from its own history.
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';

/**
 * Beside the compiled code in the image (dist/prisma/ -> /app/prisma), and beside the
 * sources when this runs from the repository (src/prisma/ -> apps/api/prisma). One
 * expression covers both because `pnpm deploy` keeps the package's own layout.
 */
const MIGRATIONS_DIR = join(__dirname, '..', '..', 'prisma', 'migrations');

/**
 * The key the CLI takes before it migrates, read off `pg_locks` while it ran. Taking the
 * same one is what stops a container starting and a developer's `migrate deploy` from
 * applying one file twice.
 */
const ADVISORY_LOCK = 72707369;

/** The table the CLI creates, column for column, so either tool can read the other's. */
export const BOOKKEEPING = `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
  "id" VARCHAR(36) PRIMARY KEY NOT NULL,
  "checksum" VARCHAR(64) NOT NULL,
  "finished_at" TIMESTAMPTZ,
  "migration_name" VARCHAR(255) NOT NULL,
  "logs" TEXT,
  "rolled_back_at" TIMESTAMPTZ,
  "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "applied_steps_count" INTEGER NOT NULL DEFAULT 0
)`;

type Migration = { name: string; sql: string; checksum: string };

type Row = {
  migration_name: string;
  checksum: string;
  finished_at: Date | null;
  rolled_back_at: Date | null;
};

/** The migrations this build carries, in the order their directory names sort. */
export function carriedMigrations(): Migration[] {
  const names = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  return names.map((name) => {
    // Hashed as bytes, which is what the CLI hashes: reading the file as text would fold
    // a CRLF on the wrong platform and invent a mismatch.
    const sql = readFileSync(join(MIGRATIONS_DIR, name, 'migration.sql'));
    return {
      name,
      sql: sql.toString('utf8'),
      checksum: createHash('sha256').update(sql).digest('hex'),
    };
  });
}

/**
 * The schema the connection string names. It is Prisma's own parameter rather than one a
 * driver reads, so without this the migration would land in whatever search path the
 * role happens to carry.
 */
function schemaOf(url: string): string {
  try {
    return new URL(url).searchParams.get('schema') || 'public';
  } catch {
    return 'public';
  }
}

/** The history squashed into 0_init on 2026-11-04; pre-squash/ holds its files for the live test. */
export const SQUASHED = [
  '0_init',
  '20260904101154_add_platform_fees',
  '20260906120000_add_account_tax_rates',
  '20260906120000_category_seed_key',
  '20260930150000_account_savings_product',
  '20261018210000_refresh_token_last_used',
  '20261026120000_platform_fee_annual_pct',
  '20261026180000_asset_quote_error',
  '20261026190000_life_event',
  '20261027120000_course_lessons',
  '20261028120000_email_change_and_session_persistence',
  '20261029120000_hand_over_letter',
  '20261029190000_relay',
  '20261029220000_relay_export',
  '20261030090000_relay_silence',
  '20261030150000_remove_hosted_demo',
  '20261101090000_user_avatar',
  '20261102120000_account_statement_template',
];
/** The checksum of that history's own 0_init, the 2026-08-17 baseline. */
export const SQUASHED_INIT = 'dc802845d9c1b44aee961a34ba9083cb6bb75e6b271f4f6a2cac08230563c04c';

/**
 * The CLI's refusals, in its order: a run that died half-way needs a person, an edited
 * file means the database and the build disagree about what was applied, and a database
 * holding a migration the build does not carry is an older image pointed at a newer
 * instance. A database that ran the whole squashed history answers 'adopt' instead.
 */
export function readHistory(rows: Row[], carried: Migration[]): 'adopt' | 'continue' {
  for (const row of rows) {
    if (row.finished_at === null && row.rolled_back_at === null) {
      throw new Error(
        `The migration ${row.migration_name} started and never finished. The database is in an unknown state: resolve it by hand before starting again.`,
      );
    }
  }
  // A rolled-back row is a failed attempt the CLI ran again under a new row.
  const applied = rows.filter((row) => row.finished_at !== null && row.rolled_back_at === null);
  const names = new Set(applied.map((row) => row.migration_name));
  const oldInit = applied.some(
    (row) => row.migration_name === '0_init' && row.checksum === SQUASHED_INIT,
  );
  if (oldInit && names.size === SQUASHED.length && SQUASHED.every((name) => names.has(name))) {
    return 'adopt';
  }
  const byName = new Map(carried.map((migration) => [migration.name, migration]));
  for (const row of applied) {
    const migration = byName.get(row.migration_name);
    // The 38 migrations of the 2026-08-17 squash are all dated before it.
    if (!migration && row.migration_name < '20260818') {
      throw new Error(
        `The database carries the migration ${row.migration_name}, from before the baseline of 2026-08-17. It cannot be brought up to date automatically: bring it up to date with a version released between 2026-08-17 and 2026-11-04 first.`,
      );
    }
    if (oldInit || (!migration && SQUASHED.includes(row.migration_name))) {
      throw new Error(
        `The database stopped part-way through the migrations replaced by 0_init on 2026-11-04 (${names.size} of ${SQUASHED.length} applied). Finish them with a version released before 2026-11-04, then start this one again: it adopts them by itself.`,
      );
    }
    if (!migration) {
      throw new Error(
        `The database carries the migration ${row.migration_name}, which this build does not. It was written by a newer version, and working from the older schema would corrupt it.`,
      );
    }
    if (migration.checksum !== row.checksum) {
      throw new Error(
        `The migration ${row.migration_name} was applied from a different file than the one this build carries. An applied migration must never be edited.`,
      );
    }
  }
  return 'continue';
}

/**
 * Brings the database the URL names up to date and answers how many migrations that
 * took. Throws, in words an operator can act on, rather than leaving a half-migrated
 * database behind: the image's CMD stops on that exit code, so the port never serves
 * against a schema the code does not match.
 */
export async function applyMigrations(url: string): Promise<number> {
  const schema = schemaOf(url);
  const carried = carriedMigrations();
  if (carried.length === 0) {
    throw new Error(
      `No migration found under ${MIGRATIONS_DIR}: this build cannot bring a database up to date.`,
    );
  }

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(`SELECT pg_advisory_lock(${ADVISORY_LOCK})`);
    await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);
    await client.query(BOOKKEEPING);

    const { rows } = await client.query<Row>(
      'SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY started_at',
    );
    let applied = new Set(rows.map((row) => row.migration_name));
    if (readHistory(rows, carried) === 'adopt') {
      // What `migrate resolve --applied 0_init` leaves, after the old rows are gone.
      const init = carried.find((migration) => migration.name === '0_init') as Migration;
      await client.query('BEGIN');
      await client.query('DELETE FROM "_prisma_migrations"');
      await client.query(
        'INSERT INTO "_prisma_migrations" (id, checksum, migration_name, logs, started_at, finished_at, applied_steps_count) VALUES ($1, $2, $3, $4, now(), now(), 0)',
        [randomUUID(), init.checksum, init.name, ''],
      );
      await client.query('COMMIT');
      applied = new Set([init.name]);
      console.log(
        `Adopted the baseline 0_init in place of the ${SQUASHED.length} migrations it replaced on 2026-11-04; no table or row was touched.`,
      );
    }

    let count = 0;
    for (const migration of carried) {
      if (applied.has(migration.name)) continue;
      const id = randomUUID();
      // The row is committed before the SQL runs, as the CLI commits it: a migration
      // that fails has to leave a trace, and a trace inside the transaction it brings
      // down leaves none.
      await client.query(
        'INSERT INTO "_prisma_migrations" (id, checksum, migration_name, started_at, applied_steps_count) VALUES ($1, $2, $3, now(), 0)',
        [id, migration.checksum, migration.name],
      );
      try {
        // The whole file in one call, which is the simple query protocol and runs every
        // statement the file holds, inside one implicit transaction. Splitting on the
        // semicolons would cut a function body in half the day one is written.
        await client.query('BEGIN');
        await client.query(migration.sql);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        const message = err instanceof Error ? err.message : String(err);
        await client
          .query('UPDATE "_prisma_migrations" SET logs = $1 WHERE id = $2', [message, id])
          .catch(() => undefined);
        throw new Error(`The migration ${migration.name} failed: ${message}`, { cause: err });
      }
      // One step: what the CLI records for a migration it applied as one file.
      await client.query(
        'UPDATE "_prisma_migrations" SET finished_at = now(), applied_steps_count = 1 WHERE id = $1',
        [id],
      );
      count += 1;
    }
    return count;
  } finally {
    await client.query(`SELECT pg_advisory_unlock(${ADVISORY_LOCK})`).catch(() => undefined);
    await client.end().catch(() => undefined);
  }
}
