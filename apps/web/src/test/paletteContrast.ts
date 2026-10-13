/**
 * The palettes as an element actually ends up wearing them, for tests that measure
 * rather than assert in prose.
 *
 * Read off index.css and never off a table of hex values copied out of it: a copy has
 * no way to stay in step with the stylesheet it was copied from, and a contrast test
 * that measures stale colours is worse than none. Production code never imports this;
 * the stylesheet comes off disk through `test/sources.ts`, the one reader the test suite
 * has, which resolves from `__dirname` and so works in a jsdom file as well as a node one.
 *
 * The arithmetic is WCAG's: contrast is a ratio of relative luminances and nothing
 * else, which is why the numbers it returns are already the greyscale answer. They do
 * not move when the hue is taken away, and that is exactly the property a highlight
 * has to be checked against.
 */
import { SKINS } from '../theme/skins';
import { readSource } from './sources';

const CSS = readSource('index.css');

/**
 * Every `selector { --token: value; ... }` block, in the order the file declares them.
 *
 * A selector is whatever follows the last `;` before the brace: what precedes a block is
 * not always only whitespace, and the very first one in the file is preceded by the
 * `@import` that opens it, so taking everything before the brace makes `:root` read as
 * `@import 'tailwindcss';\n:root` and match nothing. Every skin redeclares every colour
 * token, so that stays invisible until a token is declared on `:root` alone.
 */
const BLOCKS = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
  selectors: m[1]!
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(',')
    .map((s) => s.split(';').pop()!.trim()),
  tokens: Object.fromEntries(
    [...m[2]!.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((d) => [d[1]!, d[2]!.trim()]),
  ),
}));

/**
 * The tokens an element carrying this skin and this appearance actually ends up with.
 *
 * Source order is the whole cascade here: `:root` lays down the light default,
 * `[data-theme='dark']` the dark one, then the skin block, then the skin's own dark
 * block. Which is also why `tokyo-night`, the default, needs no block of its own.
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

/** The WCAG ratio between two `#rrggbb` values, from 1 (identical) to 21. */
export function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * What `color-mix(in srgb, colour <share>, transparent)` ends up looking like once it is
 * painted over `ground`.
 *
 * Mixing with `transparent` in sRGB is the same thing as the colour at that alpha, and
 * compositing that over an opaque ground is a plain per-channel interpolation. Which is
 * why this is arithmetic and not a browser measurement: no colour space conversion
 * happens, the browser does exactly this sum.
 */
export function tintOver(colour: string, share: number, ground: string): string {
  const channels = (hex: string) =>
    [0, 2, 4].map((i) => parseInt(hex.replace('#', '').slice(i, i + 2), 16));
  const [fg, bg] = [channels(colour), channels(ground)];
  return `#${fg
    .map((c, i) => Math.round(c * share + bg[i]! * (1 - share)))
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')}`;
}

export interface Palette {
  /** `<skin> <mode>`, which is what an assertion failure has to name to be useful. */
  name: string;
  tokens: Record<string, string>;
}

/** Every palette in every appearance it ships: twelve skins, twenty-four combinations. */
export const PALETTES: Palette[] = SKINS.flatMap((skin) =>
  skin.modes.map((mode) => ({ name: `${skin.id} ${mode}`, tokens: tokensFor(skin.id, mode) })),
);
