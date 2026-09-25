// @vitest-environment node
// Nothing here renders; this reads the sources off disk.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Border colours, and the one that is actually painted.
 *
 * `index.css` closes with an unlayered `* { border-color: var(--line) }`. An unlayered
 * declaration beats every layered one whatever its specificity, and Tailwind puts its
 * utilities in `@layer utilities`, so every border-colour utility in this app is dead:
 * measured in Chromium against the built stylesheet, `border-brand`, `border-negative`,
 * `border-line-strong`, `border-transparent`, `border-current` and an arbitrary
 * `border-[var(--negative)]` all came back `rgb(228, 224, 215)`, which is `--line`.
 * Eighty-one class lists asked for a colour other than `--line` and got `--line`.
 *
 * So a source asking for one is not a border that will be repainted later; it is a
 * sentence about the screen that is not true. The ones that were only decoration are
 * gone, and the two that a reader depends on are drawn the way the rest of this block
 * already draws its own: by a rule that is not a utility.
 */
describe('a border colour a source asks for', () => {
  const root = join(__dirname, '..');
  const css = readFileSync(join(root, 'index.css'), 'utf8');
  const sources: { file: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(tsx?|css)$/.test(entry) && !entry.includes('.test.'))
        sources.push({ file: path.slice(root.length + 1), text: readFileSync(path, 'utf8') });
    }
  };
  walk(root);

  it('is overruled by an unlayered rule, which is why none of them lands', () => {
    const star = css.indexOf('* {\n  border-color: var(--line);\n}');
    expect(star, 'the unlayered border rule is gone from index.css').toBeGreaterThan(-1);
    const before = css.slice(0, star);
    const opened = (before.match(/@layer[^;{]*\{/g) ?? []).length;
    const closed = (before.match(/^}/gm) ?? []).length;
    expect(opened, 'the rule has slipped inside an @layer').toBeLessThanOrEqual(closed);
  });

  const COLOURS =
    '(?:paper|surface-2|surface|ink-soft|ink-faint|ink|line-strong|brand-soft|brand|positive|' +
    'negative|gold|white|black|transparent|current|inherit|red-\\d+|\\[[^\\]\\s]*\\])';
  const ASKED = new RegExp(
    `(?<![\\w-])(?:[a-z0-9:_\\[\\]&>.-]+:)*border(?:-[xytblrse])?-${COLOURS}(?:/\\d+)?(?![\\w-])`,
    'g',
  );

  it('is never a colour other than the one the rule paints', () => {
    const offenders: string[] = [];
    for (const { file, text } of sources) {
      for (const [i, line] of text.split('\n').entries()) {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
        for (const m of line.matchAll(ASKED)) offenders.push(`${file}:${i + 1} ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
