// @vitest-environment node
/**
 * The three measures live in one file, and a fourth one written on a component is a defect.
 *
 * `index.css` sets out how wide a block of text is allowed to get, in three classes sorted
 * by what the block IS, and each number is argued there. What this sweep refuses is the
 * copy: a ceiling spelled on a component cannot be argued with from the one place the
 * argument is, and cannot follow it either.
 *
 * The scan reads the source as text, comments included, so a comment about one of these
 * ceilings says it in words and never in its own syntax.
 */
import { describe, expect, it } from 'vitest';
import { readSource, sources } from './sources';

/**
 * A reading ceiling written somewhere other than `index.css`.
 *
 * Two shapes: Tailwind's own `max-w-prose`, and a `max-width` given in `ch`, which is a
 * count of characters and therefore a statement about reading rather than about layout.
 * A `max-w-` in `rem`, `px` or a Tailwind size step is NOT matched: those bound a field, a
 * tooltip or a centred column, which is a layout decision and belongs where the layout is.
 */
const COPIED_CEILING = /\bmax-w-(?:prose|\[[\d.]+ch\])/g;

describe('the measure lives in index.css', () => {
  it('no component writes a reading ceiling of its own', () => {
    const found: string[] = [];
    for (const { file, text } of sources()) {
      for (const [index, row] of text.split('\n').entries()) {
        for (const hit of row.matchAll(COPIED_CEILING))
          found.push(`${file}:${index + 1}  ${hit[0]}  ${row.trim()}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('declares the three measures, and each of them once', () => {
    const css = readSource('index.css');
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

  it('every measure class a component asks for is one of the three', () => {
    const declared = new Set(['measure', 'measure-line', 'measure-note']);
    const unknown: string[] = [];
    for (const { file, text } of sources()) {
      for (const [index, row] of text.split('\n').entries()) {
        // Prose about measuring says "measure" too, so only a class list counts: the hit
        // has to sit inside a `className` value on the same line.
        if (!/className=/.test(row)) continue;
        for (const hit of row.matchAll(/\bmeasure(?:-[a-z]+)*\b/g))
          if (!declared.has(hit[0])) unknown.push(`${file}:${index + 1}  ${hit[0]}`);
      }
    }
    expect(unknown).toEqual([]);
  });
});
