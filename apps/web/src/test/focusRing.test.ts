// @vitest-environment node
// Nothing here renders: it reads the app's own stylesheet.
import { describe, expect, it } from 'vitest';
import { readSource } from './sources';

/**
 * Where a keyboard is, drawn on screen.
 *
 * WCAG 2.4.7 asks for a visible focus indicator, and `tools/keyboard.mjs` is what measures
 * it on a running instance; nothing here can, jsdom painting nothing and resolving no
 * `:focus-visible`.
 *
 * What is left in this file is the stylesheet's half: the ring of a field is one unlayered
 * rule drawing an `outline`, which is the one thing the unlayered border rules above it
 * cannot swallow. The source-level half -- no `focus:border-`, no `focus:outline-none`, and
 * an `outline-none` replaced on the spot -- is `badlen/focus-ring` in tools/eslint-rules.
 * It moved there because this file used to read the sources as text, and a class list
 * written with double quotes walked straight past it.
 */
describe('the focus ring of a field', () => {
  const css = readSource('index.css');

  it('is drawn by an unlayered rule in index.css, as an outline', () => {
    const rule = css.match(
      /input:not\(\[type='checkbox'\], \[type='radio'\], \[type='range'\]\):focus-visible,\s*select:focus-visible,\s*textarea:focus-visible\s*\{([^}]*)\}/,
    );
    expect(rule, 'the field focus ring is gone from index.css').not.toBeNull();
    const body = rule?.[1] ?? '';
    // An outline, because the unlayered border rule above it beats any border colour, and
    // `--brand`, because that is the ring every button of this app already draws.
    expect(body).toMatch(/outline:\s*2px solid var\(--brand\)/);
    expect(body).toMatch(/outline-offset:\s*2px/);
    // Unlayered: inside an `@layer` it would lose to Tailwind's own utilities, which is the
    // whole reason the rule is written by hand rather than as a class.
    const before = css.slice(0, css.indexOf(body));
    const opened = (before.match(/@layer[^;{]*\{/g) ?? []).length;
    const closed = (before.match(/^}/gm) ?? []).length;
    expect(opened, 'the rule has slipped inside an @layer').toBeLessThanOrEqual(closed);
  });
});
