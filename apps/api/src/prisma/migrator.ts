/**
 * Brings the database the URL names up to date with the migrations this build carries, the
 * job `prisma db migrate` does. The image runs it at start (migrate.ts), where the CLI
 * cannot be carried: its entry point loads Prisma Studio, a WebAssembly database and a
 * charting stack, over half the runtime image for one command. The migration engine
 * itself is already in the runtime, through the client's own toolchain package, so this
 * file only names the contract, the directory and the connection.
 *
 * The engine owns the bookkeeping, the advisory lock and the refusals, the same ones the CLI
 * applies, so a database migrated here is one `prisma db migrate` reads back unchanged.
 */
import { join } from 'node:path';
import { createPostgresControlClient } from '@prisma/orm-postgres/control';
import contractJson from './contract.json';

/** Beside the compiled code in the image (dist/prisma/ -> /app/migrations) and the sources. */
const MIGRATIONS_DIR = join(__dirname, '..', '..', 'migrations');

/**
 * Throws, with the engine's own words, rather than leaving a half-migrated database behind:
 * the image's CMD stops on that exit code, so the port never serves against a schema the
 * code does not match.
 */
export async function applyMigrations(url: string): Promise<number> {
  const client = createPostgresControlClient();
  await client.connect(url);
  try {
    const result = await client.migrate({
      invocation: { cwd: process.cwd(), configPath: undefined, dbGiven: true },
      contract: contractJson,
      migrationsDir: MIGRATIONS_DIR,
    });
    if (!result.ok) {
      const { failure } = result;
      throw new Error(failure.message ?? String(failure));
    }
    return result.value.migrationsApplied;
  } finally {
    await client.close();
  }
}
