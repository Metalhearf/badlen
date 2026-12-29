import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS = join(__dirname, '..', '..', 'migrations', 'app');
const BASELINE = '20261224T1044_baseline';
const BASELINE_HASH = 'f914241d91dff95b85407e942f889425d5d38df155c58677d73461e4663ab7d3';

/** The migration packages on disk, oldest first: their names start with a timestamp. */
function packages(): string[] {
  return readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== 'refs')
    .map((entry) => entry.name)
    .sort();
}

function manifest(name: string): { migrationHash: string; to: string } {
  return JSON.parse(readFileSync(join(MIGRATIONS, name, 'migration.json'), 'utf8')) as {
    migrationHash: string;
    to: string;
  };
}

// The engine records this hash in every database it migrates: a changed byte in the baseline
// would make a database already at it disagree with its own history, so the file is pinned.
describe('the baseline migration', () => {
  it('is the oldest migration on disk', () => {
    expect(packages()[0]).toBe(BASELINE);
  });

  it('keeps its shipped hash', () => {
    expect(manifest(BASELINE).migrationHash).toBe(BASELINE_HASH);
  });
});

// Only a migration changes a table, and the API queries the tables its contract names: a
// schema edit no migration carries, such as a column written with a Prisma 8 default where
// Prisma 7 built another type, reaches every instance as a query the database cannot answer.
describe('the contract the API runs by', () => {
  it('describes the tables the newest migration leaves', () => {
    const emitted = JSON.parse(readFileSync(join(__dirname, 'contract.json'), 'utf8')) as {
      storage: { storageHash: string };
    };
    expect(
      emitted.storage.storageHash,
      'schema.prisma and the newest migration differ: plan a migration, or run pnpm contract:emit',
    ).toBe(manifest(packages().at(-1)!).to);
  });
});
