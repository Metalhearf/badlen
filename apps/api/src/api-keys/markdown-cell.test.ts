// @vitest-environment node
import { describe, expect, it } from 'vitest';

/**
 * CodeQL alert js/incomplete-sanitization on the API reference generator: a cell escaped
 * the pipe but not a backslash in front of it, so `\|` closed the cell anyway. The
 * generated page must still keep the `\d` of a validator pattern as written.
 */
const MODULE = new URL('../../../../tools/lib/markdown-cell.mjs', import.meta.url).href;
const { cell } = (await import(/* @vite-ignore */ MODULE)) as { cell(text: string): string };

describe('markdown table cell', () => {
  it('escapes a pipe', () => {
    expect(cell('a|b')).toBe('a\\|b');
  });

  it('keeps the backslashes of a pattern that has no pipe', () => {
    expect(cell('matches(/^\\d{4}-\\d{2}$/)')).toBe('matches(/^\\d{4}-\\d{2}$/)');
  });

  it('doubles a backslash that sits in front of a pipe so the pipe stays escaped', () => {
    expect(cell('\\d|\\\\|x')).toBe('\\d\\|\\\\\\\\\\|x');
  });
});
