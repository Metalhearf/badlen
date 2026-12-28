// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The What's new text ships with the release it describes, so the release pull request
 * carries it: a `VERSION` with no pre-release suffix and no entry in both languages is
 * refused here rather than published with an empty card. Its shape is held too: a summary
 * that fits the card's three lines, and a handful of highlights a person can read.
 */
const ROOT = join(__dirname, '..', '..', '..', '..');

interface Entry {
  date: string;
  summary: string;
  highlights: Record<string, string>;
}

const read = (lng: string): Record<string, Entry> =>
  (
    JSON.parse(readFileSync(join(__dirname, 'locales', lng, 'whatsNew.json'), 'utf8')) as {
      releases: Record<string, Entry>;
    }
  ).releases;

const LANGUAGES = ['fr', 'en'] as const;
const VERSION = readFileSync(join(ROOT, 'VERSION'), 'utf8').trim();

describe('the What’s new entries', () => {
  it('exist for a final release, in both languages', () => {
    if (VERSION.includes('-')) return;
    for (const lng of LANGUAGES) {
      expect(Object.keys(read(lng)), `${lng}/whatsNew.json has no entry for ${VERSION}`).toContain(
        VERSION,
      );
    }
  });

  it('list the same versions in both languages, newest first', () => {
    const fr = Object.keys(read('fr'));
    expect(Object.keys(read('en'))).toEqual(fr);
    const numeric = (v: string) => v.split('.').map(Number);
    const sorted = [...fr].sort((a, b) => {
      const [x, y] = [numeric(a), numeric(b)];
      return y[0]! - x[0]! || y[1]! - x[1]! || y[2]! - x[2]!;
    });
    expect(fr).toEqual(sorted);
  });

  it.each(LANGUAGES)('%s keeps each summary within the card and each list readable', (lng) => {
    for (const [version, entry] of Object.entries(read(lng))) {
      expect(version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.summary.length, `${lng} ${version} summary`).toBeLessThanOrEqual(90);
      const count = Object.keys(entry.highlights).length;
      expect(count, `${lng} ${version} highlights`).toBeGreaterThanOrEqual(3);
      expect(count, `${lng} ${version} highlights`).toBeLessThanOrEqual(6);
    }
  });
});
