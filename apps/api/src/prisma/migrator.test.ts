import { describe, expect, it } from 'vitest';
import { carriedMigrations, readHistory } from './migrator';

const carried = carriedMigrations();
const done = new Date('2026-10-01T00:00:00Z');
const row = (migration_name: string, checksum = 'x') => ({
  migration_name,
  checksum,
  finished_at: done as Date | null,
  rolled_back_at: null as Date | null,
});

describe('reading the bookkeeping', () => {
  it('accepts an empty history and one this build wrote, a rolled-back attempt included', () => {
    expect(() => readHistory([], carried)).not.toThrow();
    const rows = carried.map((migration) => row(migration.name, migration.checksum));
    rows.push({ ...row('0_init'), finished_at: null, rolled_back_at: done });
    expect(() => readHistory(rows, carried)).not.toThrow();
  });

  it('refuses a migration that never finished', () => {
    expect(() =>
      readHistory([{ ...row('0_init', carried[0]!.checksum), finished_at: null }], carried),
    ).toThrow(/0_init started and never finished/);
  });

  it('refuses an edited file and a newer migration', () => {
    expect(() => readHistory([row('0_init', 'edited')], carried)).toThrow(/must never be edited/);
    expect(() => readHistory([row('20270101000000_later')], carried)).toThrow(/newer version/);
  });
});
