import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS = join(__dirname, '..', '..', 'migrations', 'app');
const BASELINE = '20261224T1044_baseline';
const BASELINE_HASH = 'f914241d91dff95b85407e942f889425d5d38df155c58677d73461e4663ab7d3';

// The engine records this hash in every database it migrates: a changed byte in the baseline
// would make a database already at it disagree with its own history, so the file is pinned.
describe('the baseline migration', () => {
  it('is the only migration on disk', () => {
    const packages = readdirSync(MIGRATIONS, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== 'refs')
      .map((entry) => entry.name);
    expect(packages).toEqual([BASELINE]);
  });

  it('keeps its shipped hash', () => {
    const manifest = JSON.parse(
      readFileSync(join(MIGRATIONS, BASELINE, 'migration.json'), 'utf8'),
    ) as { migrationHash: string };
    expect(manifest.migrationHash).toBe(BASELINE_HASH);
  });
});
