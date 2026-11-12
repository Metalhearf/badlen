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
 * The history squashed into 0_init on 2026-11-04, each with the checksum its file was applied
 * with; pre-squash/ holds those files for the live test.
 */
const SQUASHED_SUMS: Record<string, string> = {
  '0_init': 'dc802845d9c1b44aee961a34ba9083cb6bb75e6b271f4f6a2cac08230563c04c',
  '20260904101154_add_platform_fees':
    'c4651e4b3afab2af208c009532fb67c2f3b644d11d40e6dd0a168db46a9dfadb',
  '20260906120000_add_account_tax_rates':
    '0d5467561c5b449952f639db54435baeb1b627f3d4f4dbdfc98b9ae8e50e3717',
  '20260906120000_category_seed_key':
    'a1f2f56a21e2bbd69a5fd2e96d3906defbcbc967736887a3dac4d5dac8371ebd',
  '20260930150000_account_savings_product':
    '5ce89f877e84ba5d62c8320654eafe39a38c7db7f620307e4fcfd90ebded5cf6',
  '20261018210000_refresh_token_last_used':
    '7b30289e57105d3a4192b3b0eb9634bf0abd72855e5e52275ca36278994dfac9',
  '20261026120000_platform_fee_annual_pct':
    '050162b6f1d8d96b7c4a1c49a46cead5391c284419178e3c4944f474918ef90a',
  '20261026180000_asset_quote_error':
    '1888637fae41d5a340692f2212e6a521b1f5eb694b252648e0afd532f0320b66',
  '20261026190000_life_event': 'ff4b6a0952c4abef401c81ced9e132c7ca29862831ef145ef66294c71075c908',
  '20261027120000_course_lessons':
    '352fa9c0d2f004c8f25a870bc20c433efdf8f59449c0491ee7ba01f3d784161d',
  '20261028120000_email_change_and_session_persistence':
    'e0c916a5c3de2333a81cd0859f357918a8cc577cd73ee2160b24b4747534d8ef',
  '20261029120000_hand_over_letter':
    'd90d290e391bd9f045c51e6c1d88c6fe6d70bbbb720ae0d38bb711adc5c72ea5',
  '20261029190000_relay': '428a0ebd72e458a67d9a64462be5c20290d332014c1ab85b75a7e1c0fc810332',
  '20261029220000_relay_export': 'a8ae71173bc409e2eeb06d3c1b102bfac2b3731e194dcec139c87d261836ca6a',
  '20261030090000_relay_silence':
    'b2353395f4b8ee7bc7b37016346b2e101958429a80d4512bfc5471e96aafa00c',
  '20261030150000_remove_hosted_demo':
    '1f278c25999d82fe01bc4f7f84a6425a131f8c797e3188771231214ce3c409de',
  '20261101090000_user_avatar': '0b1e161b7aea5d5b35ca62a7df9339a3866c945c1a960ad9ec23ab61856b3973',
  '20261102120000_account_statement_template':
    '700f94e186c531da8f6ad05ed96b420b13a31a5ec992cd929788fd02d1f66c60',
};
export const SQUASHED = Object.keys(SQUASHED_SUMS);
/** The checksum of that history's own 0_init, the 2026-08-17 baseline. */
export const SQUASHED_INIT = SQUASHED_SUMS['0_init']!;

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
    const edited = applied.find((row) => row.checksum !== SQUASHED_SUMS[row.migration_name]);
    if (edited) {
      throw new Error(
        `The migration ${edited.migration_name} was applied from a different file than the one released, so the database may not hold the schema 0_init stands for. An applied migration must never be edited: bring the database back to the released file by hand before starting again.`,
      );
    }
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
    let applied = new Set(
      rows.filter((row) => row.rolled_back_at === null).map((row) => row.migration_name),
    );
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
