import { mkdtempSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ignoredRebuild, newestEmitTime } from './build-freshness';

/**
 * The signal that fires when the build is newer than the process serving it.
 *
 * Touching a compiled file is the whole reproduction: it is what a rebuild does, and
 * it is what the failure this guards against leaves behind when the restart that
 * should have followed never happened.
 */

const MINUTE = 60_000;

function distWith(files: Record<string, number>): string {
  const dir = mkdtempSync(join(tmpdir(), 'build-freshness-'));
  for (const [name, at] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, '');
    utimesSync(path, new Date(at), new Date(at));
  }
  return dir;
}

describe('newestEmitTime', () => {
  it('reads the most recent emit anywhere under the directory', () => {
    const now = Date.now();
    const dir = distWith({
      'main.js': now - 10 * MINUTE,
      'analysis/analysis.controller.js': now - MINUTE,
      'common/errors.js': now - 5 * MINUTE,
    });

    // Within the second: utimes stores whole seconds on some filesystems.
    expect(newestEmitTime(dir)).toBeCloseTo(now - MINUTE, -3);
  });

  it('ignores what the watcher did not write', () => {
    const now = Date.now();
    const dir = distWith({ 'main.js': now - 10 * MINUTE, 'main.js.map': now });

    expect(newestEmitTime(dir)).toBeCloseTo(now - 10 * MINUTE, -3);
  });

  it('reports nothing for an empty directory', () => {
    expect(newestEmitTime(distWith({}))).toBe(0);
  });

  it('reports nothing rather than throwing when the directory is gone', () => {
    // `nest build` deletes dist/ before writing it again, and this runs on a timer
    // inside the server: a throw here would take down the process it watches over.
    expect(newestEmitTime(join(tmpdir(), 'build-freshness-never-written'))).toBe(0);
  });
});

describe('ignoredRebuild', () => {
  const started = Date.parse('2026-08-08T06:00:00Z');

  it('says nothing about the build this process is running', () => {
    const emit = started - MINUTE;

    expect(ignoredRebuild(emit, started, started + 8 * 60 * MINUTE)).toBeNull();
  });

  it('says nothing while a restart could still be under way', () => {
    const emit = started + 60 * MINUTE;

    expect(ignoredRebuild(emit, started, emit + 5_000)).toBeNull();
  });

  it('names the lost change once the restart has clearly not happened', () => {
    const emit = started + 8 * 60 * MINUTE;
    const now = emit + 2 * MINUTE;

    const warning = ignoredRebuild(emit, started, now);

    expect(warning).toContain('Serving stale code');
    // Both ages, because either one alone reads as normal: a build two minutes old is
    // ordinary, and so is a process that has been up for eight hours.
    expect(warning).toContain('2 min ago');
    expect(warning).toContain('8 h 2 min');
  });

  it('fires on a compiled file touched under a running process', () => {
    const dir = distWith({ 'main.js': started - MINUTE });
    const touchedAt = started + 60 * MINUTE;
    utimesSync(join(dir, 'main.js'), new Date(touchedAt), new Date(touchedAt));

    expect(ignoredRebuild(newestEmitTime(dir), started, touchedAt + MINUTE)).toContain(
      'stop the dev server and start it again',
    );
  });
});
