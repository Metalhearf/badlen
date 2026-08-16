// @vitest-environment node
// Nothing here renders; this reads the sources off disk.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Where a keyboard is, drawn on screen.
 *
 * A visitor tabbing through a page has to be able to see which control they are on: WCAG
 * 2.4.7 asks for a visible focus indicator, and whether one exists is not a matter of
 * taste. `tools/keyboard.mjs` is what measures it, by photographing each stop focused and
 * unfocused on a running instance; nothing here can, because jsdom paints nothing and
 * resolves no `:focus-visible`.
 *
 * What this file holds is the source-level shape of the repair, and the accident that made
 * it necessary. Six fields asked for their ring with `focus:border-brand
 * focus:outline-none`, and that pair of utilities is the worst of both halves in this app:
 *
 *  - `focus:border-brand` never applied. `index.css` carries an unlayered
 *    `* { border-color: var(--line) }` and an unlayered `input, select, textarea` rule, and
 *    an unlayered declaration beats every layered one whatever its specificity, so all
 *    ninety-three of Tailwind's border-colour utilities are dead here.
 *  - `focus:outline-none` did apply, and removed the browser's own ring.
 *
 * So the fix is one unlayered rule in `index.css` drawing an `outline`, which is the one
 * thing that rule cannot swallow, and no field in the sources removing its outline.
 */
describe('the focus ring of a field', () => {
  const root = join(__dirname, '..');
  const css = readFileSync(join(root, 'index.css'), 'utf8');
  const sources: { file: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (entry.endsWith('.tsx') && !entry.includes('.test.'))
        sources.push({ file: path.slice(root.length + 1), text: readFileSync(path, 'utf8') });
    }
  };
  walk(root);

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

  it('is never asked for with a border colour, which no utility can set here', () => {
    const offenders = sources
      .filter(({ text }) => /focus:border-/.test(text))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it('is never removed by a field', () => {
    const offenders = sources
      .filter(({ text }) => text.includes('focus:outline-none'))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  /**
   * `outline-none` without a variant is allowed on the two controls that draw their own
   * focus state (the two `HoverCard` triggers), and only there: an element that removes the
   * ring has to draw one back on `focus-visible`, on itself, in the same class list.
   */
  it('is replaced on the spot wherever a component removes it', () => {
    const offenders: string[] = [];
    for (const { file, text } of sources) {
      for (const match of text.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
        const classes = match[1] ?? match[2] ?? '';
        if (!/(?<![\w:-])outline-none(?![\w-])/.test(classes)) continue;
        if (!classes.includes('focus-visible:')) offenders.push(`${file}: ${classes.slice(0, 80)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
