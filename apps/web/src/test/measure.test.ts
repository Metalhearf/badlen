// @vitest-environment node
/**
 * The three measures live in one file, and the widths they carry are argued there.
 *
 * `index.css` sets out how wide a block of text is allowed to get, in three classes sorted
 * by what the block IS. This holds the declaration: three of them, no more, each with the
 * number its own comment argues for. The other direction, a component writing a ceiling of
 * its own or asking for a measure that was never declared, is `badlen/measure` in
 * tools/eslint-rules. It was a scan of `src/` here, and it wanted the hit and a
 * `className=` on one line: prettier wraps a long class list, and a paragraph left with the
 * undeclared `measure-wide` passed all three cases.
 */
import { describe, expect, it } from 'vitest';
import { readSource } from './sources';

describe('the measure lives in index.css', () => {
  const css = readSource('index.css');

  it('declares the three measures, and each of them once', () => {
    // The values are argued in the comment above each rule. Held here so that moving one
    // is a change somebody made on purpose rather than a keystroke nothing notices.
    for (const [selector, width] of [
      ['.measure', '68ch'],
      ['.measure-line', '135ch'],
      ['.measure-note', '108rem'],
    ]) {
      const rule = new RegExp(`\\${selector} \\{\\n  max-width: ${width};\\n\\}`, 'g');
      expect([...css.matchAll(rule)]).toHaveLength(1);
    }
  });

  it('declares no fourth one, which the lint rule would refuse to draw', () => {
    const selectors = [...css.matchAll(/^\.(measure(?:-[a-z]+)*)\s*\{/gm)].map((m) => m[1]!);
    expect(selectors.sort()).toEqual(['measure', 'measure-line', 'measure-note']);
  });
});
