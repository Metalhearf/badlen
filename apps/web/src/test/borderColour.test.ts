// @vitest-environment node
// Nothing here renders; this reads the sources off disk.
import { describe, expect, it } from 'vitest';
import { readSource, sources as appSources } from './sources';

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
 *
 * What is held here is the stylesheet: that the unlayered rule is still there and still
 * unlayered, and that no stylesheet asks for one of these either. The class lists of the
 * app are `badlen/border-colour` in tools/eslint-rules. They were swept for here, line by
 * line, with a line opening on a comment skipped: a sentence at the end of a line of code
 * saying a chip must never ask for `border-positive` turned this file red for naming it.
 */
describe('a border colour a source asks for', () => {
  const css = readSource('index.css');
  const sources = appSources(['.css']);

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

  it('is asked for by no stylesheet either, where @apply would be as dead', () => {
    const offenders: string[] = [];
    for (const { file, text } of sources) {
      // Comments out first: the block above line 805 of index.css explains why
      // `border-line-strong` never lands, and naming it is not asking for it.
      const code = text.replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [i, line] of code.split('\n').entries())
        for (const m of line.matchAll(ASKED)) offenders.push(`${file}:${i + 1} ${m[0]}`);
    }
    expect(offenders).toEqual([]);
    // The stylesheets really were read, or the loop above proves nothing.
    expect(sources.map((s) => s.file)).toContain('index.css');
  });
});
