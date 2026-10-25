// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readSource, sources as appSources } from './sources';

/**
 * `index.css` ends with an unlayered `* { border-color: var(--line) }`, which beats every
 * layered Tailwind utility: measured in Chromium, every border-colour utility came back
 * `rgb(228, 224, 215)`, `--line`. This holds the stylesheet: the rule still there and
 * unlayered, and no `@apply` asking for one. Class lists are `badlen/border-colour` in
 * tools/eslint-rules.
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
      // Comments out first: naming a utility in prose is not asking for it.
      const code = text.replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [i, line] of code.split('\n').entries())
        for (const m of line.matchAll(ASKED)) offenders.push(`${file}:${i + 1} ${m[0]}`);
    }
    expect(offenders).toEqual([]);
    expect(sources.map((s) => s.file)).toContain('index.css');
  });
});
