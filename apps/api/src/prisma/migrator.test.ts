import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { SQUASHED, SQUASHED_INIT, carriedMigrations, readHistory } from './migrator';

const carried = carriedMigrations();
const done = new Date('2026-10-01T00:00:00Z');
const row = (migration_name: string, checksum = 'x') => ({
  migration_name,
  checksum,
  finished_at: done as Date | null,
  rolled_back_at: null as Date | null,
});
const sumOf = (name: string) =>
  createHash('sha256')
    .update(readFileSync(join(__dirname, 'pre-squash', name, 'migration.sql')))
    .digest('hex');
const oldHistory = () => SQUASHED.map((name) => row(name, sumOf(name)));

describe('reading the bookkeeping', () => {
  it('names the fixture the live test builds the old history from', () => {
    const dir = join(__dirname, 'pre-squash');
    expect(readdirSync(dir).sort()).toEqual([...SQUASHED].sort());
    const init = createHash('sha256')
      .update(readFileSync(join(dir, '0_init', 'migration.sql')))
      .digest('hex');
    expect(init).toBe(SQUASHED_INIT);
  });

  it('adopts the whole squashed history, a rolled-back attempt included', () => {
    const rows = oldHistory();
    rows.push({ ...row('20261029190000_relay'), finished_at: null, rolled_back_at: done });
    expect(readHistory(rows, carried)).toBe('adopt');
  });

  it('refuses to adopt a history one of whose files was edited, naming it', () => {
    const rows = oldHistory();
    rows[5] = { ...rows[5]!, checksum: 'edited' };
    expect(() => readHistory(rows, carried)).toThrow(
      new RegExp(`${rows[5]!.migration_name} was applied from a different file`),
    );
  });

  it('continues once adopted, so a second start adopts nothing', () => {
    expect(readHistory([row('0_init', carried[0].checksum)], carried)).toBe('continue');
    expect(readHistory([], carried)).toBe('continue');
  });

  it('refuses a history stopped part-way, naming the squash', () => {
    expect(() => readHistory(oldHistory().slice(0, 10), carried)).toThrow(
      /part-way through the migrations replaced by 0_init on 2026-11-04 \(10 of 18 applied\)/,
    );
    expect(() => readHistory(oldHistory().slice(1), carried)).toThrow(/part-way/);
  });

  it('refuses a history from before the August baseline, naming it', () => {
    expect(() => readHistory([row('20260720131117_init')], carried)).toThrow(
      /before the baseline of 2026-08-17/,
    );
  });

  it('still refuses an edited file and a newer migration', () => {
    expect(() => readHistory([row('0_init', 'edited')], carried)).toThrow(/must never be edited/);
    expect(() => readHistory([row('20270101000000_later')], carried)).toThrow(/newer version/);
  });
});
