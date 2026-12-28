import type { Stops } from '../../../../packages/brand/gradient';

type Rgb = [number, number, number];

// The production CSS minifier writes `#fff` and `#000` for the high-contrast tokens, which
// six-digit slicing read as NaN and drew as a black slab.
const read = (name: string): Rgb => {
  const hex = getComputedStyle(document.documentElement).getPropertyValue(name).trim().slice(1);
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
};
const toHex = (rgb: Rgb) =>
  '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const mix = (a: Rgb, b: Rgb, toward: number): Rgb =>
  a.map((v, i) => v + (b[i]! - v) * toward) as Rgb;

/**
 * The gradient's six stops in the active palette, read from its tokens so every palette gets
 * its own: ground, accent, ink, the warm category colour and the loss colour at night; by day
 * the same ground and accent but the warm colours mixed toward the ground, which keeps the
 * light fringe under the 4.5:1 the text beside it needs.
 */
export function paletteStops(theme: 'dark' | 'light'): Stops {
  const paper = read('--paper');
  const brand = read('--brand');
  const warm = read('--c-crypto');
  const stops =
    theme === 'light'
      ? [paper, mix(brand, paper, 0.5), brand, mix(warm, paper, 0.35), warm, paper]
      : [paper, brand, read('--ink'), warm, read('--negative'), paper];
  return stops.map(toHex) as unknown as Stops;
}
