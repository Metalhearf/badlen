// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readSource } from './sources';

/**
 * The stylesheet's half of a visible focus ring (WCAG 2.4.7): one unlayered `outline`
 * rule, which the unlayered border rules cannot swallow. `tools/keyboard.mjs` measures a
 * running instance; the source half is `badlen/focus-ring` in tools/eslint-rules.
 */
describe('the focus ring of a field', () => {
  const css = readSource('index.css');

  it('is drawn by an unlayered rule in index.css, as an outline', () => {
    const rule = css.match(
      /input:not\(\[type='checkbox'\], \[type='radio'\], \[type='range'\]\):focus-visible,\s*select:focus-visible,\s*textarea:focus-visible\s*\{([^}]*)\}/,
    );
    expect(rule, 'the field focus ring is gone from index.css').not.toBeNull();
    const body = rule?.[1] ?? '';
    // An outline, which the border rule cannot beat; `--brand`, as every button's ring.
    expect(body).toMatch(/outline:\s*2px solid var\(--brand\)/);
    expect(body).toMatch(/outline-offset:\s*2px/);
    // Inside an `@layer` it would lose to Tailwind's utilities.
    const before = css.slice(0, css.indexOf(body));
    const opened = (before.match(/@layer[^;{]*\{/g) ?? []).length;
    const closed = (before.match(/^}/gm) ?? []).length;
    expect(opened, 'the rule has slipped inside an @layer').toBeLessThanOrEqual(closed);
  });
});
