import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { TestProject } from 'vitest/node';
import { carriedMigrations } from './src/prisma/migrator';

/**
 * Migrates one PGlite for the whole run and hands its data directory to the workers.
 * Creating a cluster costs PGlite seconds, which a first test in each worker would spend
 * under its own timeout; loading a copy of one costs half a second.
 */
export default async function setup(project: TestProject) {
  const pglite = await PGlite.create();
  for (const migration of carriedMigrations()) await pglite.exec(migration.sql);
  const dump = await pglite.dumpDataDir('none');
  await pglite.close();
  const dir = await mkdtemp(join(tmpdir(), 'badlen-test-db-'));
  const file = join(dir, 'migrated.tar');
  await writeFile(file, Buffer.from(await dump.arrayBuffer()));
  project.provide('migratedDatabase', file);
  return () => rm(dir, { recursive: true, force: true });
}
