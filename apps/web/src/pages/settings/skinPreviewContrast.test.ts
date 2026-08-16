// @vitest-environment node
// Nothing here renders: it reads two files and does arithmetic on them.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SKINS } from '../../theme/skins';

/**
 * What the palette preview in Settings -> Appearance is allowed to look like, measured
 * rather than asserted in prose.
 *
 * The preview is a swatch whose only function is to be looked at: twelve palettes, each
 * drawing a figure, a gain, a loss, a curve and an allocation strip in its own tokens.
 * The curve is the fragile part. It is a 2px stroke on `--surface`, and a stroke that
 * does not clear 3:1 against what it is drawn on is a curve the reader has to hunt for —
 * which, in a box whose whole job is to let them judge a palette before choosing it, is
 * the one failure that costs the component its purpose.
 *
 * It had already happened. Drawn with `--c-equities`, the curve measured 2.42 in ayu
 * light, 2.75 in catppuccin light and 2.97 in solarized light: three palettes under the
 * floor, in the appearance most readers start in, and nothing in the suite said so.
 *
 * Two things this file refuses to do, both learned from `switchContrast.test.ts` next
 * door, which measures the same floor for the switch knob:
 *
 * - It reads the colours from `index.css` rather than from a table of hex values. A copy
 *   has no way to stay in step with the stylesheet, and the stylesheet is the one place
 *   a palette is described.
 * - It reads the *token names* from `PreferencesTab.tsx` rather than naming them here.
 *   A contrast test that measures a token the component stopped drawing with is a test
 *   that passes while the screen regresses, and that is exactly the shape of the defect
 *   it exists to catch.
 *
 * Contrast is a ratio of relative luminances and nothing else, so these numbers are
 * already the greyscale answer: they do not change when the hue is taken away.
 *
 * ## Why this one fails the run, where the axe audit only reports
 *
 * `e2e/a11y.spec.ts` runs axe's `color-contrast` rule, counts it, prints it, and
 * deliberately never fails on it, because every node it finds costs a repaint and
 * repainting a palette is the owner's arbitration, not a gate's. That rule is right, and
 * it does not reach here, twice over. axe's `color-contrast` measures *text*; this is an
 * SVG stroke, inside a box marked `aria-hidden`, which the rule cannot see at all — so
 * "report it there" was never on the table. And the arbitration this floor rests on is
 * already made and spent: no palette token changed value to satisfy it, only which
 * authentic token the preview draws with. Nothing is left open for a reader of a report
 * to decide, so leaving it as a number in a log would be an arbitration reported twice
 * and made never.
 */

/** WCAG 1.4.11: a graphical object needed to understand the content, against what it touches. */
const NON_TEXT_MIN = 3;

/** WCAG 1.4.3 AA: the swatch's figures are 8px and 10px, so ordinary text, not large. */
const TEXT_MIN = 4.5;

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

const CSS = read('../../index.css');
const COMPONENT = read('./PreferencesTab.tsx');

/** Every `selector { --token: value; ... }` block, in the order the file declares them. */
const BLOCKS = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
  selectors: m[1]!
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(',')
    .map((s) => s.trim()),
  tokens: Object.fromEntries(
    [...m[2]!.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((d) => [d[1]!, d[2]!.trim()]),
  ),
}));

/**
 * The tokens an element carrying this skin and this appearance actually ends up with.
 *
 * Source order is the whole cascade here: `:root` lays down the light default,
 * `[data-theme='dark']` the dark one, then the skin block, then the skin's own dark
 * block. Which is also why `badlen` needs no dark block of its own.
 */
function tokensFor(skin: string, mode: 'light' | 'dark'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const block of BLOCKS) {
    const applies = block.selectors.some(
      (s) =>
        s === ':root' ||
        s === `[data-skin='${skin}']` ||
        (mode === 'dark' &&
          (s === "[data-theme='dark']" ||
            s === `[data-skin='${skin}'][data-theme='dark']` ||
            s === `[data-theme='dark'][data-skin='${skin}']`)),
    );
    if (applies) Object.assign(out, block.tokens);
  }
  return out;
}

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const srgb = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0]! + 0.7152 * srgb[1]! + 0.0722 * srgb[2]!;
}

function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * The body of `SkinPreview`, so the tokens read below are the ones that component draws
 * with and not the ones this file would like it to draw with.
 *
 * Deliberately narrow: it stops at the first closing brace in the first column, which is
 * how every function in that file ends. If the shape ever moves out from under it, the
 * assertions on what it found go red rather than the measurements quietly emptying out.
 */
const PREVIEW_SOURCE = /\nfunction SkinPreview\(\)[\s\S]*?\n}/.exec(COMPONENT)?.[0] ?? '';

/** `style={{ stroke: 'var(--x)' }}` on the polyline: the curve's own colour. */
const CURVE_TOKEN = /stroke:\s*'var\((--[a-z0-9-]+)\)'/.exec(PREVIEW_SOURCE)?.[1];

/** The wash under the curve. Both stops, which have to agree for the fade to be a fade. */
const GRADIENT_TOKENS = [...PREVIEW_SOURCE.matchAll(/stopColor:\s*'var\((--[a-z0-9-]+)\)'/g)].map(
  (m) => m[1]!,
);

/** Every palette in every appearance it ships, which is what the preview has to survive. */
const COMBINATIONS = SKINS.flatMap((skin) =>
  skin.modes.map((mode) => ({ skin: skin.id, mode, tokens: tokensFor(skin.id, mode) })),
);

/** Ratio of a token against the surface the swatch is drawn on, in one palette. */
const againstSurface = (tokens: Record<string, string>, token: string) =>
  contrast(tokens[token]!, tokens['--surface']!);

describe("l'apercu de palette", () => {
  it('lit bien les douze palettes dans leurs deux apparences', () => {
    expect(COMBINATIONS).toHaveLength(24);
    for (const c of COMBINATIONS) {
      for (const token of ['--surface', '--brand', '--negative', '--positive', '--ink']) {
        expect(c.tokens[token], `${c.skin} ${c.mode} ${token}`).toMatch(/^#[0-9a-f]{3,8}$/i);
      }
    }
  });

  it('mesure les jetons que le composant dessine vraiment', () => {
    // Sans ces trois-la, un composant refondu ferait passer ce fichier a vide: il
    // mesurerait `undefined` contre `undefined`, ou plus exactement ne mesurerait rien.
    expect(PREVIEW_SOURCE, 'function SkinPreview() introuvable').not.toBe('');
    expect(CURVE_TOKEN, 'aucun stroke: var(--x) dans SkinPreview').toBeTruthy();
    expect(GRADIENT_TOKENS, 'les deux arrets du degrade').toHaveLength(2);
    // Le degrade est le trait delave: une autre teinte dessous et la courbe flotte.
    expect(new Set(GRADIENT_TOKENS)).toEqual(new Set([CURVE_TOKEN]));
    // Le fond contre lequel tout ce fichier mesure. S'il change, les chiffres aussi.
    expect(PREVIEW_SOURCE).toContain('bg-surface');
  });

  it('laisse voir la courbe sur son fond, dans les douze palettes et les deux modes', () => {
    for (const c of COMBINATIONS) {
      expect(againstSurface(c.tokens, CURVE_TOKEN!), `${c.skin} ${c.mode}`).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });

  it('a pour pire courbe ayu clair a 5.14', () => {
    // Le commentaire du composant cite ce chiffre. Sans cette assertion, seul le plancher
    // de 3 est tenu, et la prose vieillirait sans que rien ne rougisse. C'est aussi la
    // marge disponible: 2.14 au-dessus du seuil, dans la palette la plus juste.
    //
    // 4.51 avant que `--brand` d'ayu clair ne soit poussee au plancher du texte contre
    // ses trois fonds (voir `test/accentsAsInk.test.ts`): la courbe est peinte dans ce
    // jeton-la, donc l'assombrir a remonte ce chiffre avec lui.
    const pire = COMBINATIONS.map(
      (c) => [`${c.skin} ${c.mode}`, againstSurface(c.tokens, CURVE_TOKEN!)] as const,
    ).reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));

    expect(pire[0]).toBe('ayu light');
    expect(Number(pire[1].toFixed(2))).toBe(5.14);
  });

  it('garde la paire de chiffres lisible, le rouge comme le vert', () => {
    // La perte est la raison d'etre de la paire: le rouge d'une palette est la couleur la
    // plus difficile a placer, et c'est celle qui a le plus souvent mal tourne. Du texte
    // de 8px, donc le seuil du texte ordinaire et pas celui du grand texte.
    for (const c of COMBINATIONS) {
      expect(againstSurface(c.tokens, '--negative'), `${c.skin} ${c.mode}`).toBeGreaterThanOrEqual(
        TEXT_MIN,
      );
      expect(againstSurface(c.tokens, '--positive'), `${c.skin} ${c.mode}`).toBeGreaterThanOrEqual(
        TEXT_MIN,
      );
    }
  });

  it("n'a aucune marge sur la paire: nord sombre tient a 4.952", () => {
    // Ce plancher-la n'est pas serre, il est atteint. Le pire des vingt-quatre rouges et
    // verts passe de peu, et le dire ici est ce qui empeche de croire qu'il reste de la
    // place: la prochaine palette qui vise "a peu pres 4.5" rougira, et c'est voulu.
    // Trois decimales parce qu'a deux, 4.50 ne se distingue plus d'un echec.
    //
    // C'etait catppuccin clair a 4.501 tant que `--positive` et `--negative` n'etaient
    // reglees que contre `--surface`. Elles le sont maintenant contre les trois fonds
    // (`test/accentsAsInk.test.ts`), donc la palette la plus juste contre `--surface`
    // seule a change avec elles.
    const pire = COMBINATIONS.flatMap((c) =>
      (['--negative', '--positive'] as const).map(
        (token) => [`${c.skin} ${c.mode} ${token}`, againstSurface(c.tokens, token)] as const,
      ),
    ).reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));

    expect(pire[0]).toBe('nord dark --negative');
    expect(Number(pire[1].toFixed(3))).toBe(4.952);
  });
});
