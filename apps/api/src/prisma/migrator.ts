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

/**
 * The CLI's refusals, in its order: a run that died half-way needs a person, an edited
 * file means the database and the build disagree about what was applied, and a database
 * holding a migration the build does not carry is an older image pointed at a newer
 * instance.
 */
export function readHistory(rows: Row[], carried: Migration[]): void {
  for (const row of rows) {
    if (row.finished_at === null && row.rolled_back_at === null) {
      throw new Error(
        `The migration ${row.migration_name} started and never finished. The database is in an unknown state: resolve it by hand before starting again.`,
      );
    }
  }
  const byName = new Map(carried.map((migration) => [migration.name, migration]));
  // A rolled-back row is a failed attempt the CLI ran again under a new row.
  for (const row of rows.filter((row) => row.rolled_back_at === null)) {
    const migration = byName.get(row.migration_name);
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
    readHistory(rows, carried);
    const applied = new Set(
      rows.filter((row) => row.rolled_back_at === null).map((row) => row.migration_name),
    );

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
        // The file ran in one transaction, so it really was rolled back: the next start, once the
        // operator has fixed what the message names, applies it again under a new row.
        await client
          .query(
            'UPDATE "_prisma_migrations" SET logs = $1, rolled_back_at = now() WHERE id = $2',
            [message, id],
          )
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
