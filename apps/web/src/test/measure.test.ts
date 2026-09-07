// @vitest-environment node
/**
 * The three measures live in one file, and a fourth one written on a component is a defect.
 *
 * `index.css` sets out how wide a block of text is allowed to get, in three classes sorted
 * by what the block IS: `.measure` for running prose, `.measure-line` for one sentence,
 * `.measure-note` for the annotation of a figure. Each number is argued there, at length,
 * against lines counted on a running instance.
 *
 * What this sweep refuses is the copy. Twenty-two paragraphs of the wealth section once
 * carried Tailwind's `max-w-prose`, a 65ch ceiling none of them chose and none could be
 * tuned away from; the day the measure was written down, three more were still spelling a
 * ceiling of their own in `ch` on themselves. A copy cannot be argued with from the one
 * place the argument is, and it cannot follow it either: this is the same family of defect
 * as a hex value beside the stylesheet, which this repository has closed more than once.
 *
 * The scan reads the source as text, comments included, exactly like the route inventory
 * in `apps/api/src/common/controller-routes.ts`. So a comment that wants to talk about one
 * of these ceilings says it in words and never in its own syntax -- `MonteCarlo.tsx` has
 * the one comment that had to, and it says so.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..');

/** Every source the app ships, tests excluded: a test may name a class to assert it. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out.push(path);
  }
  return out;
}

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
    for (const file of sources(SRC)) {
      const text = readFileSync(file, 'utf8');
      for (const line of text.split('\n').entries()) {
        const [index, row] = line;
        for (const hit of row.matchAll(COPIED_CEILING))
          found.push(`${file.replace(`${SRC}/`, '')}:${index + 1}  ${hit[0]}  ${row.trim()}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('declares the three measures, and each of them once', () => {
    const css = readFileSync(join(SRC, 'index.css'), 'utf8');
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
    for (const file of sources(SRC)) {
      for (const [index, row] of readFileSync(file, 'utf8').split('\n').entries()) {
        // Prose about measuring says "measure" too, so only a class list counts: the hit
        // has to sit inside a `className` value on the same line.
        if (!/className=/.test(row)) continue;
        for (const hit of row.matchAll(/\bmeasure(?:-[a-z]+)*\b/g))
          if (!declared.has(hit[0]))
            unknown.push(`${file.replace(`${SRC}/`, '')}:${index + 1}  ${hit[0]}`);
      }
    }
    expect(unknown).toEqual([]);
  });
});
