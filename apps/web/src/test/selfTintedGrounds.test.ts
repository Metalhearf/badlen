// @vitest-environment node
// Nothing here renders: it reads the sources off disk and does arithmetic on index.css.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, PALETTES, tintOver } from './paletteContrast';

/**
 * A colour never writes on a wash of itself.
 *
 * The shape is everywhere in this app: a pill saying a gain in `--positive` on ten percent
 * of `--positive`, a red hover under red words, a badge on a tint of its own ink.
 *
 * There is no share that saves it, and that is what the arithmetic below records. Every
 * accent sits at the exact minimum that clears 4.5:1 against the worst of its grounds, so
 * it has no margin left on any of them; a wash of the accent moves its own ground towards
 * it, and the first tenth of a percent already spends what is not there.
 *
 * So the repair is the ground and not the share: `bg-surface-2` under the coloured word,
 * which every accent is measured against by `accentsAsInk.test.ts`, or `bg-brand-soft`
 * when the colour is `--brand`, which is a token of the palette and not a tint of the ink
 * on it. See `cushionBandGround.test.ts` for the same arithmetic one family earlier.
 */
const TEXT_MIN = 4.5;
/** Under this share, a tint is a number in a stylesheet and not a colour on a screen. */
const INVISIBLE = 0.03;
/** The four tokens the app writes words in besides the inks, all held by `accentsAsInk`. */
const ACCENTS = ['--brand', '--positive', '--negative', '--gold'];
const GROUNDS = ['--surface', '--surface-2', '--paper'];

const root = join(__dirname, '..');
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

/**
 * Every quoted run of class names in the sources, which is the unit the rule is read on: a
 * pill that washes itself has its `bg-` and its `text-` in the same quotes. Asking the
 * question of the file instead would fail one that legally holds the two in two components.
 */
const CLASS_STRINGS = sources.flatMap(({ file, text }) =>
  [...text.matchAll(/(['"`])([^'"`\n]*?)\1/g)]
    .map((m) => ({ file, value: m[2]! }))
    .filter((s) => /(?:^|\s|:)(?:bg|text|border)-/.test(s.value)),
);

describe('the ground under a word is never a tint of that word', () => {
  it('reads the class lists out of the sources', () => {
    // A rule that reads nothing passes for the same reason a rule that reads everything
    // does, so the reader is checked before it is trusted.
    expect(sources.length).toBeGreaterThan(100);
    expect(CLASS_STRINGS.length).toBeGreaterThan(500);
    expect(CLASS_STRINGS.some((s) => s.value.includes('bg-surface-2'))).toBe(true);
  });

  it('leaves no class list putting an accent on a tint of itself', () => {
    const offenders = CLASS_STRINGS.flatMap(({ file, value }) =>
      ACCENTS.filter((token) => {
        const name = token.slice(2);
        // `hover:` and `focus-visible:` count: a state is a rendering like any other, and
        // a selection state hides this family of defects exactly as a resting one does.
        const wash = new RegExp(`(?:^|\\s|:)bg-${name}/`).test(value);
        return wash && new RegExp(`(?:^|\\s|:)text-${name}(?:\\s|$)`).test(value);
      }).map((token) => `${file}: ${token} sur « ${value} »`),
    );
    expect(offenders).toEqual([]);
  });

  it('leaves no inline style painting a ground in the colour of its own text', () => {
    // A chip writing its band colour twice, once as `color` and once as a twelve percent
    // `background`, is invisible to the class-list rule above.
    const offenders = sources.flatMap(({ file, text }) =>
      [...text.matchAll(/style=\{\{([^}]*)\}\}/g)]
        .map((m) => m[1]!)
        .filter((body) => {
          const ink = body.match(/(?:^|\s)color:\s*([^,\n]+?),/)?.[1]?.trim();
          const background = body.match(/background(?:Color)?:\s*([^\n]*color-mix[^\n]*)/)?.[1];
          return !!ink && !!background && background.includes(ink);
        })
        .map((body) => `${file}: ${body.trim().slice(0, 80)}`),
    );
    expect(offenders).toEqual([]);
  });

  it('gives the three pills the sweep found a neutral ground', () => {
    // Two of the three were the pill of `AssetsTable` and the pill of
    // `NetWorthChartCard`, found separately because they were written separately. They are
    // one drawing now -- `SignedFigure`, which every signed figure of the app goes through
    // -- and its two sizes share the single class list named here. A neutral ground is the
    // repair, so it has to be held where the ground is decided, which is no longer either
    // of those two files.
    const named: [string, string][] = [
      ['components/SignedFigure.tsx', 'rounded-full bg-surface-2 font-medium tnum'],
      ['pages/Advice.tsx', 'rounded-full bg-surface-2 px-3 py-1'],
    ];
    for (const [file, needle] of named) {
      const source = sources.find((s) => s.file === file);
      expect(source, file).toBeDefined();
      expect(source!.text, `${file} a perdu son fond neutre`).toContain(needle);
    }
  });

  it('records why no share will do: the strongest one that passes is invisible', () => {
    // The measurement that decides the rule, kept so that a future palette move is read
    // against it rather than against a memory.
    const worst = PALETTES.flatMap((palette) =>
      ACCENTS.flatMap((token) =>
        GROUNDS.map((ground) => {
          const ink = palette.tokens[token]!;
          let largest = 0;
          for (let share = 0.001; share <= 0.5; share += 0.001) {
            if (contrast(ink, tintOver(ink, share, palette.tokens[ground]!)) < TEXT_MIN) break;
            largest = share;
          }
          return { name: `${palette.name} ${token} sur ${ground}`, largest };
        }),
      ),
    ).sort((a, b) => a.largest - b.largest)[0]!;
    expect(worst.largest, `la plus forte teinte qui passe, sur ${worst.name}`).toBeLessThan(
      INVISIBLE,
    );
  });

  it('mixes the demonstration chip towards --surface rather than towards transparent', () => {
    // The same law seen from the other side: `--ink` is at its own floor against
    // `--surface-2`, so a wash of any colour over that ground eats a margin that is not
    // there. The chip's ground is not its
    // own to choose -- the account button paints `--surface-2` on hover and while its
    // menu is open -- unless the wash is opaque, which is what this holds.
    const layout = sources.find((s) => s.file === 'components/AppLayout.tsx')!;
    expect(layout.text).toContain('color-mix(in srgb, var(--c-cash) 15%, var(--surface))');
    for (const palette of PALETTES) {
      const chip = tintOver(palette.tokens['--c-cash']!, 0.15, palette.tokens['--surface']!);
      expect(
        Number(contrast(palette.tokens['--ink']!, chip).toFixed(2)),
        `${palette.name}: --ink sur la puce de demonstration`,
      ).toBeGreaterThanOrEqual(TEXT_MIN);
    }
  });

  it('holds the floor on that neutral ground for all four accents', () => {
    // Which is the whole reason `bg-surface-2` is the repair: `accentsAsInk.test.ts` holds
    // these same pairs, and this reads them once more from the side of the pill.
    for (const palette of PALETTES) {
      for (const token of ACCENTS) {
        const ratio = contrast(palette.tokens[token]!, palette.tokens['--surface-2']!);
        expect(
          Number(ratio.toFixed(2)),
          `${palette.name}: ${token} sur --surface-2`,
        ).toBeGreaterThanOrEqual(TEXT_MIN);
      }
      // And `--brand-soft` for the one case that keeps a colour behind it, the buy badge
      // and the "marked read" button, which is a palette token and not a tint.
      expect(
        Number(contrast(palette.tokens['--brand']!, palette.tokens['--brand-soft']!).toFixed(2)),
        `${palette.name}: --brand sur --brand-soft`,
      ).toBeGreaterThanOrEqual(TEXT_MIN);
    }
  });
});
