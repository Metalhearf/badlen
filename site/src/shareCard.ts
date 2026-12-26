import { readFileSync } from 'node:fs';
import sharp from 'sharp';

import { copy as COPY, type Lang } from './components/copy';
import series from './components/demo-series.json' with { type: 'json' };
import { SKIN_CSS, SKIN_SCOPE } from './components/skins';
import { faceName, loadFaces, proveFaces, type Face } from './shareFonts';

/**
 * The picture a network draws beside this site's address, drawn rather than photographed.
 *
 * ## Why it is drawn
 *
 * It was a capture of the overview screen, cropped to 1200x630, and that image was honest
 * and unreadable: a feed draws these cards 500 to 600 pixels wide, and a whole interface
 * at half size holds no amount, no label and no category a reader can make out. A share
 * card is read at a glance or not at all, so this one carries one idea -- the name, a
 * sentence, and at most one figure of the product drawn large enough to survive the
 * shrinking.
 *
 * The test is that second size, not the first: a drawing is judged at 400 pixels wide.
 * The name is set around a sixth of the card's width, which is what keeps it legible
 * there, and nothing vital comes within 72 pixels of an edge, because clients crop.
 *
 * ## Where every value comes from
 *
 * Nothing here is a second copy. The colour is `@badlen/brand/tokens.css` for the site's own
 * night drawing and the application's stylesheet, through `skins.ts`, for the hues a chart
 * is drawn in. The words are `copy.ts`, in the language of the half being drawn.
 * The figures and the curve are `demo-series.json`, which `tools/demo-series.mjs` writes
 * from the demonstration account the screenshots are taken from. The mark is
 * `@badlen/brand/logo/badlen-symbol-colour.svg`. The type is the product's own two families,
 * through `shareFonts.ts`. A palette change, a reworded sentence or a new mark reaches the
 * card on the next build with nothing to do here.
 *
 * ## Four drawings, one shipped
 *
 * `SHIPPED` below names the one the tags point at; the other three are drawn by the same
 * code and exist to be chosen between. They differ in what they bet on rather than in
 * their details -- the name alone, the name and a figure, the name over the product's own
 * curve, and the card split between words and a fragment of the product.
 */

const WIDTH = 1200;
const HEIGHT = 630;
/** What clients crop into, and what nothing vital may enter. */
const MARGIN = 72;
/** The mark on the line of the name, in the drawing the site ships. */
const LOGO = 84;

export const DESIGNS = ['plain', 'figure', 'curve', 'halves'] as const;
type Design = (typeof DESIGNS)[number];

/** The drawing the site ships. Any of the four above can stand here instead. */
export const SHIPPED: Design = 'curve';

/** The custom properties of one selector, in the order the cascade reads them. */
function declarations(css: string, selector: string): Map<string, string> {
  const found = new Map<string, string>();
  const blocks = css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*)\{([^{}]*)\}/g);
  for (const [, selectors, body] of blocks) {
    if (!selectors!.split(',').some((one) => one.trim() === selector)) continue;
    for (const [, name, value] of body!.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) {
      found.set(name!, value!.trim());
    }
  }
  return found;
}

/**
 * The night palette, which is the one the card is drawn in: the image is fixed and the
 * client showing it may be in either mode, so it carries its own solid ground rather than
 * hoping for one. The site's three grounds and its ink come from its own stylesheet, the
 * category hues from the application's, which is where a chart's colour is decided.
 */
function palette(): Map<string, string> {
  const site = declarations(
    readFileSync(new URL('../../packages/brand/tokens.css', import.meta.url), 'utf8'),
    ':root',
  );
  const chart = declarations(SKIN_CSS, `[data-theme='dark'] .${SKIN_SCOPE}`);
  return new Map([...chart, ...site]);
}

/** `var(--c-cash)` and the like, as the hex the palette holds. */
function hex(colours: Map<string, string>, value: string): string {
  const token = /^var\(--([\w-]+)\)$/.exec(value.trim());
  const found = colours.get(token ? token[1]! : value.replace(/^--/, ''));
  if (!found) throw new Error(`no palette token answers ${value}`);
  return found;
}

/** The mark, drawn on a 256-unit canvas, at a size and a place on the card. */
function mark(size: number, x: number, y: number): string {
  const logo = readFileSync(
    new URL('../../packages/brand/logo/badlen-symbol-colour.svg', import.meta.url),
    'utf8',
  );
  const inner = logo.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  return `<g transform="translate(${x} ${y}) scale(${size / 256})">${inner}</g>`;
}

interface Layer {
  input: Buffer;
  left: number;
  top: number;
  /** What the layer measured, for whatever is placed under or beside it. */
  width: number;
  height: number;
}

/**
 * One run of type, set by pango and handed back measured.
 *
 * A run that came back with nothing drawn in it stops the build. `shareFonts.ts` proves the
 * faces are the product's; this is the half that proves the words arrived -- a sentence that
 * went missing would hide inside a card that still had its mark, its ground and its curve.
 */
async function type(
  markup: string,
  at: { left: number; top: number; width?: number; spacing?: number },
): Promise<Layer> {
  const { data, info } = await sharp({
    text: {
      text: markup,
      rgba: true,
      dpi: 72,
      spacing: at.spacing ?? 0,
      ...(at.width === undefined ? {} : { width: at.width, wrap: 'word' as const }),
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  const { channels } = await sharp(data).stats();
  if (channels[3]!.max === 0) {
    throw new Error(
      `the share card drew nothing at all for ${JSON.stringify(markup.slice(0, 60))}.`,
    );
  }
  return {
    input: data,
    left: Math.round(at.left),
    top: Math.round(at.top),
    width: info.width,
    height: info.height,
  };
}

/** A run of type in one of the product's faces, at a size, in a colour. */
function run(face: Face, size: number, colour: string, words: string): string {
  const escaped = words.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<span face="${faceName(face)}" size="${size}pt" foreground="${colour}">${escaped}</span>`;
}

interface Drawing {
  /** Everything vector: the ground, the mark, the curve, the ring. */
  art: string;
  /** Everything set in type, each one already measured. */
  layers: Layer[];
}

interface Ingredients {
  colours: Map<string, string>;
  copy: (typeof COPY)[Lang];
  lang: Lang;
}

/** The name and the sentence, which every drawing opens with. */
async function heading(
  { colours, copy }: Ingredients,
  at: { top: number; name: number; sentence: number; width: number },
): Promise<Layer[]> {
  const name = await type(run('display', at.name, hex(colours, '--ink'), 'Badlen'), {
    left: MARGIN,
    top: at.top,
  });
  const sentence = await type(
    run('body', at.sentence, hex(colours, '--ink-soft'), copy.hero.title),
    { left: MARGIN, top: name.top + name.height + at.sentence, width: at.width, spacing: 10 },
  );
  return [name, sentence];
}

/** The licence and the promise, in the mono face, on one line of its own. */
async function badge(
  { colours, copy }: Ingredients,
  at: { left?: number; top: number },
): Promise<Layer> {
  return type(run('mono', 26, hex(colours, '--accent'), copy.hero.badge), {
    left: at.left ?? MARGIN,
    top: at.top,
  });
}

/** The net-worth curve of the demonstration account, as an area under a line. */
function curve(colour: string, box: { x: number; y: number; w: number; h: number }): string {
  const values = series.points.map((point) => point.net);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const at = (value: number, index: number) => ({
    x: box.x + (index / (values.length - 1)) * box.w,
    y: box.y + box.h - ((value - low) / (high - low)) * box.h,
  });
  const line = values
    .map((value, index) => {
      const point = at(value, index);
      return `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
    })
    .join(' ');
  return (
    `<path d="${line} L${box.x + box.w} ${box.y + box.h} L${box.x} ${box.y + box.h} Z" ` +
    `fill="${colour}" fill-opacity="0.14"/>` +
    `<path d="${line}" fill="none" stroke="${colour}" stroke-width="7" ` +
    'stroke-linejoin="round" stroke-linecap="round"/>'
  );
}

/** The allocation by category, as the application's own ring of hues. */
function ring(
  colours: Map<string, string>,
  at: { x: number; y: number; outer: number; inner: number },
): string {
  const total = series.bands.reduce((sum, band) => sum + band.latest, 0);
  let angle = -Math.PI / 2;
  return series.bands
    .map((band) => {
      const sweep = (band.latest / total) * Math.PI * 2;
      const gap = 0.02;
      const from = angle + gap / 2;
      const to = angle + sweep - gap / 2;
      angle += sweep;
      const edge = (radius: number, a: number) =>
        `${(at.x + Math.cos(a) * radius).toFixed(1)} ${(at.y + Math.sin(a) * radius).toFixed(1)}`;
      const large = to - from > Math.PI ? 1 : 0;
      return (
        `<path d="M${edge(at.outer, from)} A${at.outer} ${at.outer} 0 ${large} 1 ` +
        `${edge(at.outer, to)} L${edge(at.inner, to)} A${at.inner} ${at.inner} 0 ${large} 0 ` +
        `${edge(at.inner, from)} Z" fill="${hex(colours, band.color)}"/>`
      );
    })
    .join('');
}

/** The name, the sentence, the mark and the licence. Nothing else, and it reads smallest. */
async function plain(it: Ingredients): Promise<Drawing> {
  return {
    art: mark(96, MARGIN, MARGIN),
    layers: [
      ...(await heading(it, { top: 214, name: 112, sentence: 44, width: WIDTH - MARGIN * 2 })),
      await badge(it, { top: HEIGHT - MARGIN - 34 }),
    ],
  };
}

/** The same, with the one figure the product exists to carry, set large enough to read. */
async function figure(it: Ingredients): Promise<Drawing> {
  const { colours, copy, lang } = it;
  const headline = series.headline[lang];
  const name = await type(run('display', 60, hex(colours, '--ink'), 'Badlen'), {
    left: MARGIN + 124,
    top: MARGIN + 14,
  });
  const reading = await type(run('body', 30, hex(colours, '--ink-faint'), copy.panel.reading), {
    left: MARGIN,
    top: 232,
  });
  const amount = await type(run('mono', 116, hex(colours, '--ink'), headline.total), {
    left: MARGIN,
    top: reading.top + reading.height + 10,
  });
  const change = await type(
    `${run('mono', 36, hex(colours, '--accent'), headline.pct)}` +
      `${run('body', 36, hex(colours, '--ink-faint'), `  ${copy.panel.change} ${series.window.label[lang]}`)}`,
    { left: MARGIN, top: amount.top + amount.height + 24 },
  );
  const sentence = await type(run('body', 34, hex(colours, '--ink-soft'), copy.hero.title), {
    left: MARGIN,
    top: HEIGHT - MARGIN - 48,
    width: WIDTH - MARGIN * 2,
  });
  return { art: mark(96, MARGIN, MARGIN), layers: [name, reading, amount, change, sentence] };
}

/**
 * The name over the product's own history, drawn as a motif rather than photographed.
 *
 * The name carries the address, in the faintest ink so that the suffix stays half as
 * loud as the name, and the mark is on its line rather than out right, where the English
 * sentence comes within 75 pixels of it. Under the name, what the product is: at 28pt
 * and 7 pixels of ink below a 96pt one it read as a single crushed block, 7 pixels being
 * 2 at the size this card is judged at.
 */
async function curved(it: Ingredients): Promise<Drawing> {
  const { colours, copy } = it;
  const name = await type(
    run('display', 96, hex(colours, '--ink'), 'Badlen') +
      run('display', 96, hex(colours, '--ink-faint'), '.fr'),
    { left: MARGIN + LOGO + 26, top: 0 },
  );
  const category = await type(run('body', 34, hex(colours, '--ink-faint'), copy.hero.category), {
    left: MARGIN,
    top: 0,
  });
  const sentence = await type(run('body', 38, hex(colours, '--ink-soft'), copy.hero.title), {
    left: MARGIN,
    top: 0,
    width: 900,
    spacing: 10,
  });

  // Each run under the one above by the gap between the letters, which is what a layer
  // measures, and the block centred: the card was set from its top edge and left its
  // lower half to the curve alone.
  const runs = [name, category, sentence];
  const gaps = [0, 35, 51];
  let bottom = 0;
  const tops = runs.map((layer, index) => {
    bottom += gaps[index]!;
    const at = bottom;
    bottom += layer.height - 1;
    return at;
  });
  const top = Math.round((HEIGHT - bottom) / 2);

  return {
    art:
      mark(LOGO, MARGIN, top + (name.height - 1) / 2 - LOGO / 2) +
      curve(hex(colours, '--accent'), { x: 0, y: 380, w: WIDTH, h: HEIGHT - 380 }),
    layers: runs.map((layer, index) => ({ ...layer, top: tops[index]! + top })),
  };
}

/** Words on one side, a fragment of the product on the other, framed tightly enough to read. */
async function halves(it: Ingredients): Promise<Drawing> {
  const { colours, copy, lang } = it;
  const panel = { x: 648, y: MARGIN, w: WIDTH - MARGIN - 648, h: HEIGHT - MARGIN * 2 };
  const middle = panel.x + panel.w / 2;
  const headline = series.headline[lang];

  const reading = await type(run('body', 26, hex(colours, '--ink-faint'), copy.panel.reading), {
    left: 0,
    top: panel.y + 268,
  });
  const amount = await type(run('mono', 46, hex(colours, '--ink'), headline.total), {
    left: 0,
    top: panel.y + 300,
  });
  const legend = await Promise.all(
    series.bands
      .slice(0, 3)
      .map(async (band, index) =>
        type(
          `${run('body', 23, hex(colours, '--ink-soft'), band.label[lang])}  ` +
            `${run('mono', 23, hex(colours, '--ink-faint'), band.share[lang])}`,
          { left: panel.x + 74, top: panel.y + 370 + index * 38 },
        ),
      ),
  );

  return {
    art:
      mark(76, MARGIN, MARGIN) +
      `<rect x="${panel.x}" y="${panel.y}" width="${panel.w}" height="${panel.h}" rx="28" ` +
      `fill="${hex(colours, '--ground-2')}" stroke="${hex(colours, '--line')}" stroke-width="2"/>` +
      ring(colours, { x: middle, y: panel.y + 148, outer: 100, inner: 68 }) +
      legend
        .map(
          (line, index) =>
            `<rect x="${panel.x + 44}" y="${line.top + 9}" width="13" height="13" ` +
            `rx="4" fill="${hex(colours, series.bands[index]!.color)}"/>`,
        )
        .join(''),
    layers: [
      ...(await heading(it, { top: 188, name: 88, sentence: 32, width: 500 })),
      await badge(it, { top: HEIGHT - MARGIN - 34 }),
      { ...reading, left: Math.round(middle - reading.width / 2) },
      { ...amount, left: Math.round(middle - amount.width / 2) },
      ...legend,
    ],
  };
}

const DRAWINGS: Record<Design, (it: Ingredients) => Promise<Drawing>> = {
  plain,
  figure,
  curve: curved,
  halves,
};

/** One card, as the PNG bytes a network will fetch. */
export async function drawShareCard(lang: Lang, design: Design): Promise<Buffer> {
  await loadFaces();
  await proveFaces();
  const colours = palette();
  const { art, layers } = await DRAWINGS[design]({ colours, copy: COPY[lang], lang });
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">` +
    `<rect width="${WIDTH}" height="${HEIGHT}" fill="${hex(colours, '--ground')}"/>${art}</svg>`;
  return sharp(Buffer.from(svg))
    .composite(layers.map(({ input, left, top }) => ({ input, left, top })))
    .png({ palette: true })
    .toBuffer();
}
