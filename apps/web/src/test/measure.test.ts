// @vitest-environment node
/**
 * The three measures `index.css` declares, each with its argued width, and no fourth. A
 * component writing its own is `badlen/measure` in tools/eslint-rules.
 */
import { describe, expect, it } from 'vitest';
import { readSource } from './sources';

describe('the measure lives in index.css', () => {
  const css = readSource('index.css');

  it('declares the three measures, and each of them once', () => {
    // Held so moving one is deliberate.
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
