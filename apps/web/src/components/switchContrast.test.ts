// @vitest-environment node
// Nothing here renders: it reads the stylesheet and does arithmetic on it.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SKINS } from '../theme/skins';

/**
 * What the switch's two states are allowed to look like, measured rather than asserted
 * in prose.
 *
 * The rule the switch has to keep is that its state never rests on hue alone. What
 * carries it besides the hue is the knob's position, 3px from one end of the track or
 * 3px from the other, and a position is only information if the knob can be seen
 * against the track it sits on. So that is the thing to measure, in every palette and
 * both appearances, and against the stylesheet rather than against a table of hex
 * values copied out of it: a copy has no way to stay in step.
 *
 * The knob is a --surface disc inside a --ink ring, and it is two colours for exactly
 * this reason. Neither survives alone: a --surface disc on the resting --line-strong
 * track sinks to 1.38:1 in ayu light, and an --ink ring vanishes outright at 1.00:1 in
 * high-contrast light, where --ink and --line-strong are the same black. They fail in
 * different palettes, which is what makes the pair hold everywhere. The knob is
 * perceivable when *either* edge is, so the better of the two is what these assertions
 * take.
 *
 * Contrast is a ratio of relative luminances and nothing else, so these numbers are
 * already the greyscale answer: they do not change when the hue is taken away.
 */

/** WCAG 1.4.11: a part of a control that carries meaning needs this against what it touches. */
const NON_TEXT_MIN = 3;

const CSS = readFileSync(fileURLToPath(new URL('../index.css', import.meta.url)), 'utf8');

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

/** Every palette in every appearance it ships, which is what the switch has to survive. */
const COMBINATIONS = SKINS.flatMap((skin) =>
  skin.modes.map((mode) => ({ skin: skin.id, mode, tokens: tokensFor(skin.id, mode) })),
);

/** How well the knob shows against a given track: the better of its fill and its ring. */
function knobAgainst(tokens: Record<string, string>, track: string): number {
  return Math.max(
    contrast(tokens['--surface']!, tokens[track]!),
    contrast(tokens['--ink']!, tokens[track]!),
  );
}

describe("l'interrupteur", () => {
  it('lit bien les douze palettes dans leurs deux apparences', () => {
    expect(COMBINATIONS).toHaveLength(24);
    for (const c of COMBINATIONS) {
      for (const token of ['--surface', '--ink', '--line-strong', '--brand']) {
        expect(c.tokens[token], `${c.skin} ${c.mode} ${token}`).toMatch(/^#[0-9a-f]{3,8}$/i);
      }
    }
  });

  it("laisse voir la position du rond a l'arret, partout", () => {
    for (const c of COMBINATIONS) {
      expect(knobAgainst(c.tokens, '--line-strong'), `${c.skin} ${c.mode}`).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });

  it('laisse voir la position du rond en marche, partout', () => {
    for (const c of COMBINATIONS) {
      expect(knobAgainst(c.tokens, '--brand'), `${c.skin} ${c.mode}`).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });

  it('a pour pires cas solarized clair a 3.32 et ayu clair a 4.51', () => {
    // Le commentaire du composant cite ces deux chiffres. Sans cette assertion, seul le
    // plancher de 3 est tenu, et la prose vieillirait sans que rien ne rougisse.
    const pire = (track: string) =>
      COMBINATIONS.map(
        (c) => [`${c.skin} ${c.mode}`, knobAgainst(c.tokens, track)] as const,
      ).reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));

    const arret = pire('--line-strong');
    expect(arret[0]).toBe('solarized light');
    expect(Number(arret[1].toFixed(2))).toBe(3.32);

    const marche = pire('--brand');
    expect(marche[0]).toBe('ayu light');
    expect(Number(marche[1].toFixed(2))).toBe(4.51);
  });

  it('a besoin de ses deux bords: ni le disque ni son anneau ne suffit seul', () => {
    // La raison d'etre du rond a deux couleurs. Chacune tombe sous le plancher dans une
    // palette, et pas la meme, donc retirer l'une ou l'autre casse l'etat a l'arret.
    const disqueSeul = COMBINATIONS.map((c) =>
      contrast(c.tokens['--surface']!, c.tokens['--line-strong']!),
    );
    const anneauSeul = COMBINATIONS.map((c) =>
      contrast(c.tokens['--ink']!, c.tokens['--line-strong']!),
    );
    expect(Math.min(...disqueSeul)).toBeLessThan(NON_TEXT_MIN);
    expect(Math.min(...anneauSeul)).toBeLessThan(NON_TEXT_MIN);
  });

  it('ne fait pas reposer la marche sur la seule teinte de la piste', () => {
    // La piste en marche doit deja se detacher de la carte qui la porte, sinon un
    // interrupteur allume ressemble a un trou dans la carte.
    for (const c of COMBINATIONS) {
      expect(
        contrast(c.tokens['--brand']!, c.tokens['--surface']!),
        `${c.skin} ${c.mode}`,
      ).toBeGreaterThanOrEqual(NON_TEXT_MIN);
    }
  });
});
