import { useMemo, useSyncExternalStore } from 'react';

/** A colour as it is painted, 0-255 per channel. */
type Rgb = [number, number, number];

/** The floor ordinary text has to clear, WCAG 2.1 again. */
const TEXT_MIN = 4.5;

/** What a label laid on a coloured ground is written with. */
export interface LabelInk {
  /** `var(--ink)` or `var(--paper)`, whichever reads better on that ground. */
  fill: string;
  /** True when neither clears the floor and the label needs a ground of its own. */
  veil: boolean;
}

/** WCAG relative luminance. */
function luminance([r, g, b]: Rgb): number {
  const [x, y, z] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * x + 0.7152 * y + 0.0722 * z;
}

/** The WCAG ratio between two painted colours, from 1 to 21. */
function contrastRatio(a: Rgb, b: Rgb): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** `hue` at `weight` of itself over `under`, which is the sum the browser does. */
export function composite(hue: Rgb, under: Rgb, weight: number): Rgb {
  return hue.map((c, i) => Math.round(c * weight + under[i]! * (1 - weight))) as Rgb;
}

/**
 * The better of the two inks on a ground, and whether even that one misses the floor.
 *
 * The question this answers is why no fixed colour works: a block's hue is whichever
 * `--c-*` the reader's own holdings land on, and a palette's hues span too much luminance
 * for one ink to clear 4.5:1 against all of them — the two ends want opposite inks.
 */
export function pickInk(ground: Rgb, ink: Rgb, paper: Rgb): LabelInk {
  const onInk = contrastRatio(ground, ink);
  const onPaper = contrastRatio(ground, paper);
  // A veil is `--surface`, which is a ground `--ink` is written on everywhere else in the
  // app; the better ink against the block is the wrong one once the block is covered, and
  // on a dark palette it is `--paper`, which is the page's own near-black.
  if (Math.max(onInk, onPaper) < TEXT_MIN) return { fill: 'var(--ink)', veil: true };
  return { fill: onInk >= onPaper ? 'var(--ink)' : 'var(--paper)', veil: false };
}

/**
 * The colour an expression resolves to in the palette the page is wearing.
 *
 * Read off the live stylesheet through one hidden element rather than from a table of hex
 * values: a copy cannot stay in step with `index.css`, which is where every palette lives.
 * Only opaque expressions are asked for, so what comes back is always `rgb(…)`; a
 * translucent one serialises as `oklab(…)` and is composited here instead (`composite`).
 */
function resolve(expr: string): Rgb | null {
  if (typeof document === 'undefined') return null;
  const probe = document.createElement('span');
  probe.style.display = 'none';
  probe.style.color = expr;
  document.body.appendChild(probe);
  const read = getComputedStyle(probe).color;
  probe.remove();
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(read);
  return m ? ([Number(m[1]), Number(m[2]), Number(m[3])] as Rgb) : null;
}

/** What a label takes when the palette cannot be read, jsdom included: its own ground. */
const UNKNOWN: LabelInk = { fill: 'var(--ink)', veil: true };

/** The palette the page is wearing: the two attributes `ThemeProvider` writes on it. */
const palette = {
  subscribe(notify: () => void) {
    const watch = new MutationObserver(notify);
    watch.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-skin'] });
    return () => watch.disconnect();
  },
  read: () => `${document.documentElement.dataset.theme}|${document.documentElement.dataset.skin}`,
};

/**
 * The ink for a label written on a hue tinted over the card under it.
 *
 * Watching the attributes rather than `useTheme` so that a colour picked here can never
 * be the last palette's: the two are written by that provider but also by the contrast
 * sweep, which changes palette without going through React at all.
 */
export function useLabelInk(): (hue: string, weight: number) => LabelInk {
  const worn = useSyncExternalStore(palette.subscribe, palette.read, () => '');
  return useMemo(() => {
    const cache = new Map<string, LabelInk>();
    return (hue, weight) => {
      const seen = cache.get(`${hue}|${weight}`);
      if (seen) return seen;
      const [painted, surface, ink, paper] = [
        hue,
        'var(--surface)',
        'var(--ink)',
        'var(--paper)',
      ].map(resolve);
      const answer =
        painted && surface && ink && paper
          ? pickInk(composite(painted, surface, weight), ink, paper)
          : UNKNOWN;
      cache.set(`${hue}|${weight}`, answer);
      return answer;
    };
    // The palette is the whole of what these colours depend on.
  }, [worn]);
}
