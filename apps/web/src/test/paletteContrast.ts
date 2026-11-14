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
function tokensFor(skin: string, mode: 'light' | 'dark', vision?: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const block of BLOCKS) {
    const applies = block.selectors.some(
      (s) =>
        s === ':root' ||
        s === `[data-skin='${skin}']` ||
        (mode === 'dark' &&
          (s === "[data-theme='dark']" ||
            s === `[data-skin='${skin}'][data-theme='dark']` ||
            s === `[data-theme='dark'][data-skin='${skin}']`)) ||
        (vision !== undefined &&
          (s === `[data-vision='${vision}']` ||
            (mode === 'dark' &&
              (s === `[data-vision='${vision}'][data-theme='dark']` ||
                s === `[data-vision='${vision}'][data-theme='dark'][data-skin='${skin}']`)))),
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

/** The same twenty-four, worn under one colour-vision override. */
export const visionPalettes = (vision: string): Palette[] =>
  SKINS.flatMap((skin) =>
    skin.modes.map((mode) => ({
      name: `${skin.id} ${mode} ${vision}`,
      tokens: tokensFor(skin.id, mode, vision),
    })),
  );

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const encode = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** Linear sRGB as Oklab `[L, a, b]`. */
function oklabOf([r, g, b]: [number, number, number]): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const linearOf = (hex: string) =>
  [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number];

/** `#rrggbb` as Oklab `[L, a, b]`. */
const oklab = (hex: string) => oklabOf(linearOf(hex));

/**
 * Machado, Oliveira & Fernandes (2009) at severity 1, on linear sRGB: the simulation the
 * dataviz validator measures colour-vision deficiency with, and its 8 and 6 are calibrated
 * on this model and no other.
 */
const MACHADO = {
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritan: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

/** ΔE (Oklab ×100) between two `#rrggbb` as a reader with this deficiency sees them. */
export function cvdDistance(a: string, b: string, kind: keyof typeof MACHADO): number {
  const seen = (hex: string) => {
    const rgb = linearOf(hex);
    const clamp = (row: number[]) =>
      Math.min(1, Math.max(0, row[0]! * rgb[0] + row[1]! * rgb[1] + row[2]! * rgb[2]));
    const [r, g, bl] = MACHADO[kind];
    return oklabOf([clamp(r!), clamp(g!), clamp(bl!)]);
  };
  const [x, y] = [seen(a), seen(b)];
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/** Distance in Oklab between two `#rrggbb` colours: what "looks like the same colour" is. */
export function oklabDistance(a: string, b: string): number {
  const [x, y] = [oklab(a), oklab(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/** An Oklch colour as `#rrggbb`, its chroma reduced until it fits sRGB. */
function fromOklch(lightness: number, chroma: number, hue: number): string {
  const rgb = (c: number) => {
    const [a, b] = [c * Math.cos((hue * Math.PI) / 180), c * Math.sin((hue * Math.PI) / 180)];
    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
  };
  const fits = (c: number) => rgb(c).every((v) => v >= -1e-4 && v <= 1 + 1e-4);
  let [low, high] = [0, chroma];
  if (!fits(chroma))
    for (let i = 0; i < 30; i++)
      [low, high] = fits((low + high) / 2) ? [(low + high) / 2, high] : [low, (low + high) / 2];
  return `#${rgb(fits(chroma) ? chroma : low)
    .map((v) =>
      Math.round(encode(Math.min(1, Math.max(0, v))) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/**
 * A colour expression of the app as one palette paints it: a token, a token naming another,
 * or the one relative shape `--c-paper` and `--c-autre` are written in, `oklch(from var(--x) calc(l ± a) c
 * calc(h + b))`. Null for anything else, so a new shape is noticed rather than misread.
 */
export function resolveColour(tokens: Record<string, string>, expression: string): string | null {
  let value: string | undefined = expression;
  for (let hop = 0; hop < 4 && value?.startsWith('var('); hop++) value = tokens[value.slice(4, -1)];
  if (value?.startsWith('#')) return value;
  const relative =
    value &&
    /^oklch\(from var\((--[a-z0-9-]+)\) calc\(l ([+-]) ([\d.]+)\) c calc\(h \+ (\d+)\)\)$/.exec(
      value,
    );
  const base = relative && resolveColour(tokens, `var(${relative[1]})`);
  if (!relative || !base) return null;
  const [l, a, b] = oklab(base);
  const hue = (Math.atan2(b, a) * 180) / Math.PI + Number(relative[4]);
  const shift = Number(relative[3]) * (relative[2] === '-' ? -1 : 1);
  return fromOklch(l + shift, Math.hypot(a, b), hue);
}
