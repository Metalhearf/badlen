/**
 * Contrast sweep: every page of a running Badlen, on all twenty-four palettes, measured.
 *
 * A contrast is arithmetic. It is computed, not discussed, and a value under the floor is
 * a fact about the product rather than an opinion about it. This walks the pages and
 * reports those facts.
 *
 * ## What it measures, and against what floor
 *
 * WCAG 2.1 contrast ratio, `(L1 + 0.05) / (L2 + 0.05)` over relative luminance:
 *
 *  - **4.5:1** for ordinary text;
 *  - **3:1** for large text (>= 24 px, or >= 18.66 px at weight 700+), and for the
 *    non-text things that carry meaning: the border of a field, the track of a switch,
 *    an icon standing alone with no label beside it.
 *
 * ## Why it composites, and does not read tokens two at a time
 *
 * The value that matters is the one a reader's eye receives, and it is rarely the value
 * of a token. `--brand` at 12 % over `--surface` is a third colour; a `color-mix`, a
 * translucent overlay and an ancestor's `opacity` each produce one too. So nothing here
 * pairs tokens: for every piece of text on screen it composites the actual painted stack
 * from the document root down (each background over the one behind it, each faded by the
 * opacities above it) and measures the rendered ink against that. And it does not read
 * those colours either, it paints them: Tailwind v4 hands back `oklab(…)` for anything
 * with an opacity, and a browser is the only thing that converts every space it accepts.
 *
 * The one thing it cannot composite is a background *image*: a gradient has no single
 * colour. There the composited colour under it is what stands, and the image's own colour
 * stops are measured too and reported under `AT RISK`, because whether a half-pixel dot of
 * paper texture sits behind a letter is a look at the screen and not a number.
 *
 * ## Why it changes palettes without reloading
 *
 * `ThemeProvider` writes `data-theme` and `data-skin` on `<html>` and nothing else; every
 * token is an attribute selector in `index.css`. So a palette change is two attributes,
 * the cascade recomputes, and one page load serves all twenty-four. Reloading instead
 * would be twenty-four times the queries, the seeding and the charts, for the same
 * numbers. The attributes are read back after each measure: if React had put its own
 * values back, every palette after the first would be a copy of the default reported
 * under another name, which is the failure mode this whole file exists to avoid.
 *
 * ## The states
 *
 * Rest is not the whole story: the defect that started this night was in a *selected*
 * state. `STATES` picks what to measure. `rest` is the page as it sits; `hover` and
 * `focus` re-measure the interactive elements with `:hover` and `:focus-visible` forced
 * on, through CDP (`Emulation.forceCSSState` is not exposed, so this uses the protocol's
 * `CSS.forcePseudoStates`), which is the only way to read a hover colour without moving a
 * pointer forty times a page.
 *
 * ## What is behind a click: `OVERLAYS=1`
 *
 * Everything above measures a page nobody has touched, which leaves the dialogs, the
 * drawers and the menus unmeasured: they are not in the document until a control is
 * pressed. With `OVERLAYS=1` the run presses the controls of each route instead of
 * measuring it at rest, and measures the colours *inside* whatever opens on top, on the
 * same twenty-four palettes and against the same floors. The pressing is
 * `tools/lib/badlen-overlays.mjs`, shared with `dialogs.mjs` so that the two sweeps open
 * the same things the same way.
 *
 * One overlay is measured once: the same panel reached from two routes is the same panel,
 * and the palettes it is measured on do not depend on the page behind it.
 *
 * ## What is before a session: `SIGNED_OUT=1`
 *
 * Every run above starts by signing in, and a signed-in browser is sent away from
 * `/connexion` by the page itself. So the first screen an unknown reader sees, and the two
 * password screens beside it, were in no contrast run at all on any palette: the sweep did
 * not skip them, it could not reach them. With `SIGNED_OUT=1` there is no sign-in and no
 * link discovery, the redirect check is off (landing on the login form is the run working
 * rather than a dead session), and `PUBLIC_ROUTES` is what gets measured.
 *
 * It is a separate run and not an extra route because the two lists exclude each other: a
 * session reaches one or the other, never both.
 *
 * This is NOT part of `pnpm test`. It needs a live instance and a browser, and it takes
 * minutes. See tools/README.md.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chromium,
  discoverRoutes,
  SessionLost,
  signInOnce,
  PUBLIC_ROUTES,
  STATIC_ROUTES,
  waitForContent,
} from './lib/badlen-page.mjs';
import { installOverlayProbe, OVERLAY_DENY } from './lib/badlen-overlays.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

/** The instance to measure. Always an address given from outside; never one in here. */
const BASE = (process.env.BASE ?? 'http://localhost:5173').replace(/\/$/, '');
/** Where the JSON report lands, when one is asked for. */
const OUT_DIR = process.env.OUT_DIR ?? join(HERE, 'contrast-out');
/** Unset means "the browser Playwright installed for itself", which is what the image has. */
const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? undefined;
/** How long a route gets to show real content before it is filed as unmeasured. */
const CONTENT_TIMEOUT = Number(process.env.CONTENT_TIMEOUT ?? 20_000);
/** Set ROUTES to measure a subset; it also turns link discovery off. */
const ROUTES_OVERRIDE = process.env.ROUTES ? process.env.ROUTES.split(',') : null;
/** The viewport. Wide by default: a narrow one hides the tables behind a card layout. */
const WIDTH = Number(process.env.WIDTH ?? 1280);
const HEIGHT = Number(process.env.HEIGHT ?? 900);
/** Set to measure what a click opens instead of the page at rest. See the header. */
const OVERLAYS = process.env.OVERLAYS === '1';
/**
 * Set to measure the screens that exist before a session: the sign-in page and the two
 * password screens beside it. See the header for why they need a mode of their own.
 */
const SIGNED_OUT = process.env.SIGNED_OUT === '1';
/** How long an overlay is given to appear after the click that should open it. */
const OPEN_WAIT = Number(process.env.OPEN_WAIT ?? 350);
/** Controls pressed on one route, at most. Both this and the name are `dialogs.mjs`'s. */
const MAX_CANDIDATES = Number(process.env.MAX_CANDIDATES ?? 80);

/**
 * The palettes, as `apps/web/src/theme/skins.ts` lists them. Written down rather than
 * imported because that file is TypeScript and this is a plain script; the run reads the
 * real list off the running build's stylesheets (see `shippedSkins`) and measures anything
 * this copy has missed, so the copy going stale costs a printed line and not a blind spot.
 */
const SKINS = [
  'badlen',
  'minimal',
  'tokyo-night',
  'catppuccin-mocha',
  'dracula',
  'nord',
  'rose-pine',
  'gruvbox',
  'solarized',
  'github',
  'ayu',
  'high-contrast',
];
const MODES = ['light', 'dark'];
const PALETTES = (
  process.env.SKINS ? SKINS.filter((s) => process.env.SKINS.split(',').includes(s)) : SKINS
).flatMap((skin) => MODES.map((mode) => ({ skin, mode })));

const ALL_STATES = ['rest', 'hover', 'focus'];
const STATES = process.env.STATES ? process.env.STATES.split(',') : ['rest'];
const unknownState = STATES.find((s) => !ALL_STATES.includes(s));
if (unknownState) {
  // Refused rather than ignored: a typo in `STATES` would otherwise print a report that
  // says nothing about the state it was asked for, and look exactly like a clean one.
  console.error(`Unknown state "${unknownState}". STATES takes ${ALL_STATES.join(', ')}.`);
  process.exit(2);
}

/* ------------------------------------------------------------- the measure -- */

/**
 * What runs INSIDE the page, twice per palette: once to find what is worth measuring,
 * then once per palette to read the colours off it.
 *
 * Split in two because the walk is the expensive half. Finding the targets on a 9 000 px
 * page costs a `Range` per text node and a `getComputedStyle` per ancestor; reading a
 * colour off an element already found costs one `getComputedStyle`. Twenty-four palettes
 * of the first would be minutes a page.
 */
function installMeasure() {
  const W = {};
  window.__contrast = W;

  /**
   * Colour is animated here, and a measure taken mid-animation is a colour nobody ever
   * sees. Thirty-six components carry a `transition-colors`, so swapping the palette
   * starts hundreds of 160 ms fades at once and `getComputedStyle` faithfully returns
   * whatever frame it lands on: the first run of this file reported `#1b1b17` ink on a
   * `#1a1a16` surface at 1.01:1 on nine dark palettes, which is the light palette's ink
   * caught halfway to the dark one. Killed rather than waited out: a wait is a guess at
   * the longest transition on the page, and this is the same fact with no guess in it.
   */
  if (!document.getElementById('contrast-sweep-still')) {
    const style = document.createElement('style');
    style.id = 'contrast-sweep-still';
    style.textContent =
      '*, *::before, *::after { transition: none !important; animation: none !important; }';
    document.head.appendChild(style);
  }

  /**
   * Any CSS colour, as sRGB and an alpha, measured by painting it rather than read.
   *
   * A regular expression over the computed value is the obvious way and it is wrong here.
   * Tailwind v4 writes every colour-with-opacity as a `color-mix(in oklab, …)`, and Chrome
   * hands that back in the space it was mixed in: `oklab(0.945947 -0.000286 0.0124 / 0.4)`.
   * Read as three numbers that is `rgb(0.95, -0.0003, 0.012)`, black, and a 40 % card tint
   * over white surfaced as a `#999999` backdrop with ink measured against it at 1.63:1 on
   * twelve palettes. Twenty-six of the fifty-five findings of the first full run were that
   * one mistake.
   *
   * So the browser converts, which is the only thing that knows every space it accepts:
   * the colour is painted once over white and once over black, and the two readings give
   * the alpha (from how far apart they are) and the colour (from the black one). Cached,
   * because a page asks for the same forty values several thousand times.
   */
  const painter = document.createElement('canvas');
  painter.width = painter.height = 1;
  const brush = painter.getContext('2d', { willReadFrequently: true });
  const parsed = new Map();
  const parse = (value) => {
    if (!value || value === 'transparent' || value === 'none') return null;
    if (parsed.has(value)) return parsed.get(value);
    // An unparseable value leaves `fillStyle` where it was, and two different sentinels
    // tell that apart from a value that happens to equal one of them.
    brush.fillStyle = '#010203';
    brush.fillStyle = value;
    const first = brush.fillStyle;
    brush.fillStyle = '#040506';
    brush.fillStyle = value;
    if (brush.fillStyle !== first) {
      parsed.set(value, null);
      return null;
    }
    const paintOver = (base) => {
      brush.fillStyle = base;
      brush.fillRect(0, 0, 1, 1);
      brush.fillStyle = value;
      brush.fillRect(0, 0, 1, 1);
      return brush.getImageData(0, 0, 1, 1).data;
    };
    const onWhite = paintOver('#ffffff');
    const onBlack = paintOver('#000000');
    // Straight alpha: over white a colour reads `c*a + 255*(1-a)`, over black `c*a`, so
    // their difference is `255*(1-a)`. Averaged over the three channels against rounding.
    const spread =
      (onWhite[0] - onBlack[0] + (onWhite[1] - onBlack[1]) + (onWhite[2] - onBlack[2])) / 3;
    const a = Math.max(0, Math.min(1, 1 - spread / 255));
    const colour =
      a < 0.004
        ? { r: 0, g: 0, b: 0, a: 0 }
        : { r: onBlack[0] / a, g: onBlack[1] / a, b: onBlack[2] / a, a };
    parsed.set(value, colour);
    return colour;
  };

  /** `src` over `dst`, both opaque-or-not, straight alpha. `dst` is assumed opaque. */
  const over = (src, dst) => ({
    r: src.r * src.a + dst.r * (1 - src.a),
    g: src.g * src.a + dst.g * (1 - src.a),
    b: src.b * src.a + dst.b * (1 - src.a),
    a: 1,
  });

  const luminance = ({ r, g, b }) => {
    const channel = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };

  const ratio = (a, b) => {
    const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (l1 + 0.05) / (l2 + 0.05);
  };

  const hex = ({ r, g, b }) =>
    '#' +
    [r, g, b]
      .map((v) =>
        Math.round(Math.max(0, Math.min(255, v)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');

  /**
   * The colour actually painted behind `el`, plus the colours a background image can put
   * there instead.
   *
   * The chain is walked from the root DOWN to the element, not up from it, and that is
   * the whole correctness of this function. `opacity` composites a group: an element with
   * `opacity: .5` is drawn into its own buffer and blended at 50 % onto its parent, so it
   * fades itself and its descendants and it does NOT fade the parent behind it. Walking
   * up and multiplying as you go applies a child's opacity to its ancestors' backgrounds,
   * which is backwards: it turned the opaque page under a `disabled:opacity-50` button
   * into a half-transparent layer over white and reported ink on greys no palette holds.
   * Downwards, the factor at each node is the product of the opacities above it, which is
   * what the compositor uses.
   *
   * The base is white, which is what a browser paints when nothing else does.
   *
   * A background *image* has no single colour, and a first version filed every element
   * under one as unmeasurable. On this app that was 168 components on one page, because
   * the paper texture is a `radial-gradient` of half-pixel dots over the whole document:
   * a measure that gives up there gives up on everything. So the composited colour stands
   * (the dots cover a fraction of a percent of the surface), and the image's own colour
   * stops come back as `alternatives`, measured separately and reported as a risk rather
   * than as a finding. A half-pixel dot is not what a reader reads a letter against; a
   * hero gradient covering a card is, and that is the case this keeps visible.
   */
  const backdrop = (el) => {
    const chain = [];
    for (let p = el; p; p = p.parentElement) chain.push(p);
    chain.reverse();

    let colour = { r: 255, g: 255, b: 255, a: 1 };
    const alternatives = [];
    let imaged = null;
    let opacity = 1;
    for (const p of chain) {
      const s = getComputedStyle(p);
      const own = Number(s.opacity);
      if (!Number.isNaN(own) && own < 1) opacity *= own;
      const bg = parse(s.backgroundColor);
      if (bg && bg.a > 0) colour = over({ ...bg, a: bg.a * opacity }, colour);
      if (s.backgroundImage && s.backgroundImage !== 'none') {
        imaged = s.backgroundImage.slice(0, 60);
        // Every colour space a stop can be written in, not just `rgb`: see `parse`.
        const STOP = /(?:rgba?|hsla?|oklab|oklch|lab|lch|hwb|color)\([^)]*\)|#[0-9a-f]{3,8}\b/gi;
        for (const stop of s.backgroundImage.matchAll(STOP)) {
          const c = parse(stop[0]);
          if (c && c.a > 0.05) alternatives.push(over({ ...c, a: c.a * opacity }, colour));
        }
      }
    }
    return { colour, imaged, opacity, alternatives };
  };

  const classes = (el) =>
    el.className && typeof el.className === 'string'
      ? el.className.trim().split(/\s+/).slice(0, 3).join('.')
      : '';
  const signature = (el) => `${el.tagName.toLowerCase()}${classes(el) ? '.' + classes(el) : ''}`;

  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0;
  };

  /**
   * Everything on the page whose colour has a floor to clear, found once.
   *
   * Three kinds:
   *  - `text`, one entry per text node with a visible box. Measured through a `Range`,
   *    because a screen-reader label shares its span with the amount beside it and an
   *    element-level read cannot tell them apart. Under 4 px wide is one of those labels,
   *    clipped by construction, and is skipped.
   *  - `ui`, the border of a field or a control: it is what tells a reader where to type.
   *  - `icon`, an `svg` with no text anywhere in the control around it. An icon next to
   *    its own label is decoration and carries no meaning of its own; alone, it is the
   *    only thing saying what the button does.
   */
  /**
   * True when the thing is an inactive interface component.
   *
   * WCAG 1.4.3 and 1.4.11 both exempt those in the same words: text that is part of an
   * inactive component has no contrast requirement, and neither does its border. Greying
   * a control out is precisely how a product says "not now", and a floor that refused it
   * would ask the product to stop saying it. `disabled:opacity-50` is what this app uses,
   * and unexempted it reported a disabled Save button at 1.33:1 on twenty-four palettes
   * across nine routes: the loudest finding of the first full run, and not a defect.
   */
  const inactive = (el) => {
    for (let p = el; p; p = p.parentElement) {
      if (p.disabled === true) return true;
      if (p.getAttribute && p.getAttribute('aria-disabled') === 'true') return true;
      if (p.matches && p.matches(':disabled')) return true;
    }
    return false;
  };

  /**
   * True when the text is there for the ear only, clipped away from every eye.
   *
   * `sr-only` is `position:absolute; width:1px; height:1px; overflow:hidden` with a clip
   * on top, so the box is one pixel and the words inside it overflow it silently. That
   * matters here because text is measured through a `Range`, and a `Range` returns the
   * box the text would occupy, not the box it is allowed to show: a screen-reader label
   * reads as a hundred pixels of ordinary text and comes back with the contrast of a
   * colour nobody can see. The 4 px rule above only catches the ones that happen to be
   * short.
   *
   * WCAG 1.4.3 is about perceiving text visually; text that is not rendered visually has
   * no ratio to clear. Three of the twelve findings left on the last full run were the
   * same `span.sr-only` under a tinted cell.
   */
  const clippedAway = (el) => {
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      const clips = s.overflow !== 'visible' || s.clipPath !== 'none' || s.clip !== 'auto';
      if (!clips) continue;
      const r = p.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return true;
    }
    return false;
  };

  /** The SVG elements that put paint on screen. `svg` and `g` are containers, not paint. */
  const PAINTED = 'path,rect,circle,ellipse,line,polyline,polygon,text,tspan,textPath,use';

  /**
   * True when the colour on the `<svg>` itself is a colour something inside it draws.
   *
   * An `<svg>` element paints nothing: `fill` and `stroke` on the root only matter because
   * the shapes inside inherit them, which is exactly how a lucide icon works (the root
   * carries `stroke="currentColor"` and its four paths draw with it). A chart is the other
   * shape: every recharts mark carries its own `fill`/`stroke`, nothing inherits, and the
   * root's computed `fill` stays at the CSS initial value, `rgb(0, 0, 0)`.
   *
   * Reading the root regardless made that initial black the ink of every chart and reported
   * a sparkline at 1.08:1 on sixteen dark palettes: the loudest finding of the first full
   * run, and a colour painted nowhere on the page. So the root's colour is only ink when a
   * visible painting descendant actually draws with it. Compared as computed strings, since
   * two elements resolving to the same string resolve to the same colour.
   *
   * The charts this rejects are not thereby clean: their marks carry the `--c-*` hues and
   * are measured by nobody. The run says so in its own section rather than dropping them.
   */
  const drawsItsOwnPaint = (svg) => {
    const s = getComputedStyle(svg);
    const own = [s.fill, s.stroke].filter((v) => v && v !== 'none');
    if (!own.length) return false;
    for (const child of svg.querySelectorAll(PAINTED)) {
      const r = child.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const cs = getComputedStyle(child);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
      if (own.includes(cs.fill) || own.includes(cs.stroke)) return true;
    }
    return false;
  };

  /**
   * What `collect` walks. `null` is the whole page; an element is that element.
   *
   * Set to the open overlay by the `OVERLAYS=1` run, so that a dialog is not measured
   * along with the six hundred rows of the page it opened over. It only narrows what is
   * *found*: the surface each target is measured against is still composited from the
   * document root down, which is where the backdrop and the page behind it are.
   */
  W.scope = null;

  W.collect = () => {
    const targets = [];
    const root = W.scope ?? document.body;
    W.exempt = 0;
    W.unseen = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.textContent || '').trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName)) continue;
      if (!visible(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      range.detach();
      if (r.width < 4 || r.height < 4) continue;
      if (clippedAway(el)) {
        W.unseen += 1;
        continue;
      }
      if (inactive(el)) {
        W.exempt += 1;
        continue;
      }
      targets.push({ el, kind: 'text', sample: text.slice(0, 40).replace(/\s+/g, ' ') });
    }

    for (const el of root.querySelectorAll('input, select, textarea')) {
      if (!visible(el)) continue;
      if (inactive(el)) {
        W.exempt += 1;
        continue;
      }
      targets.push({ el, kind: 'ui', sample: `${el.tagName.toLowerCase()} border` });
    }

    W.selfPainted = [];
    for (const el of root.querySelectorAll('svg')) {
      if (!visible(el)) continue;
      const host = el.closest('button, a, [role="button"], label') ?? el.parentElement;
      const labelled = host && (host.innerText || '').trim().length > 0;
      if (labelled) continue;
      if (inactive(el)) {
        W.exempt += 1;
        continue;
      }
      if (!drawsItsOwnPaint(el)) {
        W.selfPainted.push({
          signature: signature(el),
          sample: `svg in ${signature(host ?? el)}`,
        });
        continue;
      }
      targets.push({ el, kind: 'icon', sample: `icon in ${signature(host ?? el)}` });
    }

    W.targets = targets;
    return {
      targets: targets.length,
      exempt: W.exempt,
      unseen: W.unseen,
      selfPainted: W.selfPainted,
    };
  };

  /** The floor this target has to clear, in the palette-independent sense. */
  const floorFor = (t, style) => {
    if (t.kind !== 'text') return 3;
    const size = parseFloat(style.fontSize);
    const weight = Number(style.fontWeight) || 400;
    return size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
  };

  /**
   * Reads one palette off the targets found by `collect`.
   *
   * Returns one row per target under its floor, plus the count of everything measured, so
   * an empty finding can be told from a page nobody looked at.
   */
  W.measure = () => {
    const findings = [];
    const unmeasurable = [];
    let measured = 0;
    for (const t of W.targets ?? []) {
      if (!t.el.isConnected || !visible(t.el)) continue;
      const s = getComputedStyle(t.el);
      // Text and icons are painted ON their element, so its own background counts; a
      // border is painted at its edge, against what is outside it, so the field's own
      // background is the wrong surface and its parent's is the right one.
      const back = backdrop(t.kind === 'ui' ? (t.el.parentElement ?? t.el) : t.el);
      let ink = null;
      if (t.kind === 'ui') {
        // The side that actually draws: a field usually paints all four the same, and
        // when it does not, the weakest is the one a reader has to find. Read against the
        // parent's surface (see `back` above), which is what a border sits at the edge of.
        const sides = [
          'borderTopColor',
          'borderRightColor',
          'borderBottomColor',
          'borderLeftColor',
        ];
        const widths = [
          'borderTopWidth',
          'borderRightWidth',
          'borderBottomWidth',
          'borderLeftWidth',
        ];
        const drawn = sides
          .map((side, i) => ({ colour: parse(s[side]), width: parseFloat(s[widths[i]]) }))
          .filter((b) => b.colour && b.colour.a > 0 && b.width > 0);
        if (!drawn.length) continue;
        ink = drawn.map((b) => b.colour).sort((a, b) => a.a - b.a)[0];
      } else {
        ink = parse(s.color);
        if (t.kind === 'icon' || t.el.ownerSVGElement) {
          const fill = parse(s.fill);
          const stroke = parse(s.stroke);
          // Inside an `<svg>`, `color` is only what `currentColor` resolves to: the letters
          // of an axis label are painted by `fill`, and recharts sets that per element. Read
          // as `color`, every tick on every chart was measured in the ink of the page rather
          // than in its own. `currentColor` computes to the element's colour, so `fill` and
          // `stroke` already hold the painted value; `none` parses to null and leaves
          // `color` standing.
          ink =
            (fill && fill.a > 0 ? fill : null) ?? (stroke && stroke.a > 0 ? stroke : null) ?? ink;
        }
      }
      if (!ink || ink.a === 0) continue;
      // An ancestor's `opacity: 0` is a thing not drawn, not a thing drawn badly. The
      // rail's collapse handle is one (`opacity-0 group-hover:opacity-100`), and reading
      // it composited everything to white and reported a white icon on white on all
      // twenty-four palettes. Its hover and its `pointer-coarse` state are real and are
      // what `STATES=hover` is for; at rest there is nothing there to measure.
      if (back.opacity < 0.05) continue;
      if (t.kind === 'text' && s.webkitTextFillColor && s.webkitTextFillColor !== s.color) {
        const filled = parse(s.webkitTextFillColor);
        if (filled && filled.a === 0) continue; // text painted by a gradient clip
        if (filled) ink = filled;
      }

      const bg = back;
      const painted = over({ ...ink, a: ink.a * bg.opacity }, bg.colour);
      const value = ratio(painted, bg.colour);
      const floor = floorFor(t, s);
      measured += 1;
      if (value < floor - 0.005) {
        findings.push({
          signature: signature(t.el),
          kind: t.kind,
          sample: t.sample,
          ratio: Math.round(value * 100) / 100,
          floor,
          fg: hex(painted),
          bg: hex(bg.colour),
          fontSize: t.kind === 'text' ? Math.round(parseFloat(s.fontSize) * 10) / 10 : null,
          fontWeight: t.kind === 'text' ? Number(s.fontWeight) || 400 : null,
        });
        continue;
      }
      // Clears the floor against the surface, and would not against a colour its own
      // background image can put there. Reported apart: whether the image covers enough
      // of the letter to matter is a look at the screen, not a number.
      const worstAlternative = bg.alternatives
        .map((c) => ({ c, r: ratio(over({ ...ink, a: ink.a * bg.opacity }, c), c) }))
        .sort((a, b) => a.r - b.r)[0];
      if (worstAlternative && worstAlternative.r < floor - 0.005) {
        unmeasurable.push({
          signature: signature(t.el),
          sample: t.sample,
          why:
            `${value.toFixed(2)}:1 on ${hex(bg.colour)}, but ${worstAlternative.r.toFixed(2)}:1 ` +
            `on the ${hex(worstAlternative.c)} of ${bg.imaged}`,
        });
      }
    }
    return { findings, unmeasurable, measured };
  };

  /** The interactive elements, as CDP node ids can only be asked for one selector. */
  W.interactive = () =>
    [
      ...document.querySelectorAll(
        'a, button, input, select, textarea, [role="button"], [tabindex]',
      ),
    ]
      .filter(visible)
      .slice(0, 120);

  return true;
}

/* ---------------------------------------------------------- forcing a state -- */

/**
 * Forces `:hover` or `:focus-visible` on every interactive element of the page at once,
 * through CDP.
 *
 * Playwright can hover one element, and a page holds a hundred; hovering each in turn is
 * a hundred round trips and a scroll that changes the layout under the measure. The
 * protocol sets the pseudo-state directly, on as many nodes as asked, and changes nothing
 * else about the page.
 */
async function forceState(client, state) {
  const { root } = await client.send('DOM.getDocument', { depth: -1, pierce: false });
  const { nodeIds } = await client.send('DOM.querySelectorAll', {
    nodeId: root.nodeId,
    selector: 'a, button, input, select, textarea, [role="button"], [tabindex], summary, label',
  });
  // `rest` is the same call with an empty list, which is how a forced state is released.
  const forced =
    state === 'hover'
      ? ['hover']
      : state === 'focus'
        ? ['focus', 'focus-visible', 'focus-within']
        : [];
  for (const nodeId of nodeIds) {
    await client
      .send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: forced })
      .catch(() => {});
  }
  return nodeIds.length;
}

/* --------------------------------------------------------------- the sweep -- */

/**
 * The palettes the running build actually ships, read off its own stylesheets.
 *
 * `index.css` is the one place a palette is described, and it describes each one as a
 * `[data-skin='<id>']` block of tokens. So the selectors in the loaded sheets are the
 * real list, and a palette added there is measured without touching this file. The list
 * above stays as the fallback for a build whose sheets cannot be read (a cross-origin
 * stylesheet throws on `cssRules`), and a difference between the two is printed rather
 * than swallowed: a skin measured by nobody is the one way this sweep can be quietly
 * incomplete.
 */
async function shippedSkins(page) {
  return page
    .evaluate(() => {
      const found = new Set();
      for (const sheet of document.styleSheets) {
        let rules;
        try {
          rules = sheet.cssRules;
        } catch {
          continue; // cross-origin sheet; the caller falls back to its own list
        }
        for (const rule of rules) {
          for (const match of (rule.selectorText ?? '').matchAll(
            /\[data-skin=['"]([^'"]+)['"]\]/g,
          )) {
            found.add(match[1]);
          }
        }
      }
      return [...found];
    })
    .catch(() => []);
}

async function measureRoute(page, client, route) {
  await page.goto(`${BASE}/${route}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  // Not in the signed-out run, where the login form is the page we came for and landing
  // on it is the run working. Everywhere else it means the session died mid-sweep.
  if (!SIGNED_OUT && new URL(page.url()).pathname.startsWith('/connexion')) {
    throw new SessionLost(
      `/${route} sent the browser to /connexion: the session is gone. Stopping rather ` +
        `than measuring the login form under every route name.`,
    );
  }
  const { ready, why } = await waitForContent(page, CONTENT_TIMEOUT);
  if (!ready) return { route, unmeasured: why };
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);

  const rows = [];
  const notMeasurable = [];
  let targets = 0;
  let exempt = 0;
  let unseen = 0;
  let selfPainted = [];
  for (const state of STATES) {
    await forceState(client, state).catch(() => {});
    if (state !== 'rest') await page.waitForTimeout(120);
    await page.evaluate(installMeasure);
    const collected = await page.evaluate(() => window.__contrast.collect());
    targets = collected.targets;
    exempt = collected.exempt;
    unseen = collected.unseen ?? 0;
    selfPainted = collected.selfPainted ?? [];
    const read = await measurePalettes(page, route, state);
    rows.push(...read.rows);
    notMeasurable.push(...read.unmeasurable);
    if (read.emptyOn) {
      return { route, unmeasured: `${targets} target(s) found, none measurable` };
    }
  }
  return { route, rows, notMeasurable, targets, exempt, unseen, selfPainted };
}

/**
 * Reads the targets `collect` has already found, once per palette.
 *
 * Split out of `measureRoute` because the overlay walk needs exactly the same twenty-four
 * readings of a set of targets it found another way, and the check that React has not put
 * its own palette back is the half of this that must not be written twice.
 */
async function measurePalettes(page, route, state) {
  const rows = [];
  const unmeasurable = [];
  for (const { skin, mode } of PALETTES) {
    await page.evaluate(
      ([s, m]) => {
        document.documentElement.setAttribute('data-skin', s);
        document.documentElement.setAttribute('data-theme', m);
      },
      [skin, mode],
    );
    // Two frames, so the cascade has recomputed before anything is read.
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
    const stuck = await page.evaluate(
      ([s, m]) =>
        document.documentElement.getAttribute('data-skin') !== s ||
        document.documentElement.getAttribute('data-theme') !== m,
      [skin, mode],
    );
    if (stuck) {
      throw new Error(
        `the page put its own palette back on /${route} while measuring ${skin}/${mode}: ` +
          `every palette after the first would be a copy of the default under another name.`,
      );
    }
    const measure = await page.evaluate(() => window.__contrast.measure());
    for (const f of measure.findings) rows.push({ ...f, route, skin, mode, state });
    for (const u of measure.unmeasurable) unmeasurable.push({ ...u, route, skin, mode, state });
    if (!measure.measured) return { rows, unmeasurable, emptyOn: `${skin}/${mode}` };
  }
  return { rows, unmeasurable, emptyOn: null };
}

/* ------------------------------------------------- what a click opens on top -- */

/**
 * How many routes may press the same control before it is left alone.
 *
 * `dialogs.mjs`'s number and its reason: the header and the sidebar are on all 54 routes,
 * so without it the sweep presses the same theme switch fifty-four times.
 */
const TRIES_PER_SIGNATURE = Number(process.env.TRIES_PER_SIGNATURE ?? 2);

/** A route ready to have its controls pressed, and the palette it arrived on. */
async function openRouteForOverlays(page, route) {
  await page.goto(`${BASE}/${route}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  if (new URL(page.url()).pathname.startsWith('/connexion')) {
    throw new SessionLost(
      `/${route} sent the browser to /connexion: the session is gone. Stopping rather ` +
        `than opening the dialogs of the login form under every route name.`,
    );
  }
  const { ready, why } = await waitForContent(page, CONTENT_TIMEOUT);
  if (!ready) return { ready: false, why };
  await page.waitForTimeout(200);
  await page.evaluate(installOverlayProbe);
  const prepared = await page.evaluate(
    ([deny, limit]) => window.__dlg.prepare(deny, limit),
    [OVERLAY_DENY, MAX_CANDIDATES],
  );
  const home = await page.evaluate(() => ({
    skin: document.documentElement.getAttribute('data-skin'),
    mode: document.documentElement.getAttribute('data-theme'),
  }));
  return { ready: true, home, ...prepared };
}

/**
 * Presses the controls of one route and measures the colours of whatever opens on top.
 *
 * The panel is measured on the palette carousel exactly as a page is, with `scope` set to
 * it so that the six hundred rows behind it are not measured again under its name. It is
 * then closed the way `dialogs.mjs` closes one (Escape, then the control inside that says
 * it closes it), because the next candidate has to be pressed on a page in a known state.
 */
async function measureRouteOverlays(page, client, route, tried, seen) {
  let opened = await openRouteForOverlays(page, route);
  if (!opened.ready) return { route, unmeasured: opened.why };

  const rows = [];
  const notMeasurable = [];
  const found = [];
  const selfPainted = [];
  let targets = 0;
  let exempt = 0;
  let unseen = 0;
  let clicks = 0;
  let repeats = 0;
  const candidates = opened.candidates;
  for (const candidate of candidates) {
    const history = tried.get(candidate.signature) ?? { tries: 0, opened: 0 };
    if (history.opened === 0 && history.tries >= TRIES_PER_SIGNATURE) continue;

    const before = page.url();
    const click = await page.evaluate((s) => window.__dlg.press(s), candidate.signature);
    if (click.gone) continue;
    clicks += 1;
    history.tries += 1;
    tried.set(candidate.signature, history);
    await page.waitForTimeout(OPEN_WAIT);

    const overlay = await page.evaluate(() => window.__dlg.detect()).catch(() => null);
    if (!overlay) {
      if (page.url() !== before) {
        opened = await openRouteForOverlays(page, route);
        if (!opened.ready) return { route, unmeasured: opened.why, rows, notMeasurable };
      } else {
        await page.evaluate(() => window.__dlg.restoreIfToggled());
      }
      continue;
    }
    history.opened += 1;
    tried.set(candidate.signature, history);

    if (seen.has(overlay.signature)) {
      repeats += 1;
    } else {
      seen.add(overlay.signature);
      let inside = 0;
      for (const state of STATES) {
        await forceState(client, state).catch(() => {});
        if (state !== 'rest') await page.waitForTimeout(120);
        await page.evaluate(installMeasure);
        const collected = await page.evaluate(() => {
          window.__contrast.scope = window.__dlg.overlay;
          return window.__contrast.collect();
        });
        inside = collected.targets;
        targets += collected.targets;
        exempt += collected.exempt;
        unseen += collected.unseen ?? 0;
        for (const s of collected.selfPainted ?? []) selfPainted.push(s);
        const read = await measurePalettes(page, route, state);
        for (const r of read.rows) rows.push({ ...r, overlay: overlay.name || overlay.signature });
        for (const u of read.unmeasurable) {
          notMeasurable.push({ ...u, overlay: overlay.name || overlay.signature });
        }
      }
      await forceState(client, 'rest').catch(() => {});
      await page.evaluate((p) => {
        document.documentElement.setAttribute('data-skin', p.skin);
        document.documentElement.setAttribute('data-theme', p.mode);
      }, opened.home);
      found.push({
        signature: overlay.signature,
        name: overlay.name,
        role: overlay.role,
        targets: inside,
        trigger: candidate.words,
      });
    }

    // Closed the way the overlay sweep closes one, and for the same reason: the next
    // candidate is pressed on the page this leaves behind.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    let state = await page.evaluate(() => window.__dlg.afterClose());
    if (!state.closed) {
      const closer = await page.evaluate(() => window.__dlg.focusCloser());
      if (closer) {
        await page.keyboard.press('Enter');
        await page.waitForTimeout(250);
        state = await page.evaluate(() => window.__dlg.afterClose());
      }
    }
    if (state.closed) {
      opened = await page
        .evaluate(
          ([deny, limit]) => window.__dlg.prepare(deny, limit),
          [OVERLAY_DENY, MAX_CANDIDATES],
        )
        .then((prepared) => ({ ...opened, ...prepared }));
    } else {
      opened = await openRouteForOverlays(page, route);
      if (!opened.ready) return { route, unmeasured: opened.why, rows, notMeasurable };
    }
  }

  return {
    route,
    rows,
    notMeasurable,
    targets,
    exempt,
    unseen,
    selfPainted,
    overlays: found,
    clicks,
    repeats,
  };
}

/* ------------------------------------------------------------------ run it -- */

const writing = await mkdir(OUT_DIR, { recursive: true }).then(
  () => true,
  (e) => {
    console.log(`No JSON report: ${OUT_DIR} is not writable (${e.code}). Set OUT_DIR.`);
    return false;
  },
);

const browser = await chromium.launch({ executablePath: CHROMIUM_PATH });
const results = [];
let stopped = null;

try {
  // The signed-out run has no session to make, and making one would be the bug: a
  // signed-in browser is sent away from /connexion by the page itself.
  const session = SIGNED_OUT ? undefined : await signInOnce(browser, BASE);
  const context = await browser.newContext({
    storageState: session,
    viewport: { width: WIDTH, height: HEIGHT },
    locale: 'fr-FR',
  });
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send('DOM.enable');
  await client.send('CSS.enable');

  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  const shipped = await shippedSkins(page);
  const missed = shipped.filter((id) => !SKINS.includes(id));
  const gone = SKINS.filter((id) => shipped.length && !shipped.includes(id));
  if (missed.length) {
    // Not when `SKINS` names a subset: an explicit list is a choice, and quietly adding
    // to it would make a two-palette run print twenty-four.
    const measuring = process.env.SKINS ? 'not measured, SKINS names a subset' : 'measured anyway';
    console.log(`Palettes in the stylesheets and not in this file (${measuring}): ${missed}`);
    if (!process.env.SKINS) {
      PALETTES.push(...missed.flatMap((skin) => MODES.map((mode) => ({ skin, mode }))));
    }
  }
  if (gone.length) console.log(`Palettes in this file and not in the stylesheets: ${gone}`);

  let routes = ROUTES_OVERRIDE;
  if (!routes && SIGNED_OUT) {
    // Nothing to discover without a session: every address under /comptes answers with
    // the sign-in form, and walking for them would report it three more times.
    routes = PUBLIC_ROUTES;
  } else if (!routes) {
    const discovered = await discoverRoutes(page, BASE, { timeout: CONTENT_TIMEOUT }).catch(
      () => [],
    );
    routes = [...STATIC_ROUTES, ...discovered];
    console.log(`${discovered.length} address(es) discovered under /comptes:`);
    for (const route of discovered) console.log(`  /${route}`);
    if (!discovered.length) {
      console.log('  NONE: no category, no tab and no account is in this run.');
    }
  }
  console.log(
    `${routes.length} route(s) x ${PALETTES.length} palette(s) x ${STATES.length} state(s)\n`,
  );

  /** Signature -> how many routes have pressed it, for the overlay walk. */
  const tried = new Map();
  /** Overlay signatures already measured: the same panel is the same panel. */
  const seen = new Set();

  for (const [index, route] of routes.entries()) {
    const label = route || 'dashboard';
    process.stdout.write(`[${index + 1}/${routes.length}] /${label} `);
    const result = OVERLAYS
      ? await measureRouteOverlays(page, client, route, tried, seen)
      : await measureRoute(page, client, route);
    results.push(result);
    if (result.unmeasured) console.log(`: NOT MEASURED, ${result.unmeasured}`);
    else if (OVERLAYS) {
      console.log(
        `: ${result.clicks} control(s) pressed, ${result.overlays.length} overlay(s) measured` +
          `${result.repeats ? `, ${result.repeats} already measured elsewhere` : ''}, ` +
          `${result.targets} target(s), ${result.rows.length} finding(s)`,
      );
    } else {
      console.log(
        `: ${result.targets} target(s), ${result.rows.length} finding(s)` +
          `${result.exempt ? `, ${result.exempt} exempt (inactive)` : ''}` +
          `${result.unseen ? `, ${result.unseen} clipped from sight` : ''}`,
      );
    }
  }
} catch (e) {
  stopped = e;
} finally {
  await browser.close();
}

/* ------------------------------------------------------------- the report -- */

const rows = results.flatMap((r) => r.rows ?? []);
const unmeasurable = results.flatMap((r) => r.notMeasurable ?? []);
const unmeasured = results.filter((r) => r.unmeasured);

console.log('\n' + '='.repeat(78));
console.log(
  `CONTRAST SWEEP of ${BASE} at ${WIDTH}px, ${PALETTES.length} palettes` +
    `${OVERLAYS ? ', inside what a click opens' : ''}`,
);
console.log('='.repeat(78));

// Said here and not only at the end, because a partial report reads exactly like a
// complete one: the routes the run never reached leave no line anywhere below.
if (stopped) {
  console.log(
    `\nINCOMPLETE. The run stopped after ${results.length} route(s): ${stopped.message}\n` +
      `Everything below is what it had measured by then, and says nothing about the rest.`,
  );
}

if (unmeasured.length) {
  console.log('\nPAGES NEVER MEASURED, and their silence below means nothing\n');
  for (const r of unmeasured) console.log(`  /${r.route || 'dashboard'}: ${r.unmeasured}`);
}

/**
 * One component under the floor on nineteen palettes is one defect, not nineteen. Grouped
 * by what draws it, with the worst ratio it reaches and the palettes it reaches it on.
 */
const groups = new Map();
for (const row of rows) {
  const key = `${row.signature}|${row.kind}|${row.state}|${row.overlay ?? ''}`;
  if (!groups.has(key)) {
    groups.set(key, {
      key,
      signature: row.signature,
      kind: row.kind,
      state: row.state,
      overlay: row.overlay ?? null,
      floor: row.floor,
      worst: row,
      palettes: new Set(),
      routes: new Set(),
      n: 0,
    });
  }
  const g = groups.get(key);
  g.n += 1;
  g.palettes.add(`${row.skin}/${row.mode}`);
  g.routes.add(row.route || 'dashboard');
  if (row.ratio < g.worst.ratio) g.worst = row;
}
const ordered = [...groups.values()].sort((a, b) => a.worst.ratio - b.worst.ratio);

console.log(`\nUNDER THE FLOOR: ${ordered.length} component(s), ${rows.length} measurement(s)\n`);
for (const g of ordered) {
  const w = g.worst;
  console.log(
    `  ${w.ratio.toFixed(2)}:1 (floor ${g.floor}) ${g.signature} [${g.kind}${
      g.state === 'rest' ? '' : ', ' + g.state
    }]`,
  );
  console.log(
    `      ${w.fg} on ${w.bg}${w.fontSize ? `, ${w.fontSize}px/${w.fontWeight}` : ''}, ` +
      `worst on ${w.skin}/${w.mode}, « ${w.sample} »`,
  );
  console.log(
    `      ${g.palettes.size} palette(s): ${[...g.palettes].slice(0, 6).join(', ')}` +
      `${g.palettes.size > 6 ? ', …' : ''}`,
  );
  console.log(
    `      ${g.routes.size} route(s): ${[...g.routes].slice(0, 5).join(', ')}` +
      `${g.routes.size > 5 ? ', …' : ''}`,
  );
  if (g.overlay) console.log(`      inside: ${g.overlay}`);
}
if (!ordered.length) console.log('  nothing under the floor.');

if (unmeasurable.length) {
  const byWhy = new Map();
  for (const u of unmeasurable) {
    const key = `${u.signature}|${u.why}`;
    if (!byWhy.has(key)) byWhy.set(key, { ...u, n: 0 });
    byWhy.get(key).n += 1;
  }
  console.log(
    `\nAT RISK OVER A BACKGROUND IMAGE: ${byWhy.size} component(s) clearing the floor ` +
      `against their surface and not against a colour their own background image paints\n`,
  );
  for (const u of [...byWhy.values()].sort((a, b) => b.n - a.n).slice(0, 15)) {
    console.log(`  ${u.signature}: ${u.why}`);
    console.log(`      ${u.n} reading(s), « ${u.sample} »`);
  }
}

/**
 * The drawings whose colour is on their own marks, which is every chart in this app.
 *
 * Printed rather than dropped: an `<svg>` whose shapes carry their own `fill` is not a
 * clean `<svg>`, it is one nobody measured. Its marks are the `--c-*` hues, and whether a
 * series line clears 3:1 against the card behind it is a question about twelve palettes at
 * once, so it belongs in the open questions and not in a silence.
 */
const selfPainted = new Map();
for (const r of results) {
  for (const s of r.selfPainted ?? []) {
    const key = `${s.signature}|${s.sample}`;
    if (!selfPainted.has(key)) selfPainted.set(key, { ...s, routes: new Set() });
    selfPainted.get(key).routes.add(r.route || 'dashboard');
  }
}
if (selfPainted.size) {
  const drawings = [...selfPainted.values()];
  const total = drawings.reduce((n, d) => n + d.routes.size, 0);
  console.log(
    `\nNOT MEASURED, THEIR MARKS CARRY THEIR OWN COLOUR: ${total} drawing(s) whose ` +
      `<svg> paints nothing itself\n`,
  );
  for (const d of drawings.sort((a, b) => b.routes.size - a.routes.size).slice(0, 10)) {
    console.log(
      `  ${d.sample}: ${d.routes.size} route(s): ${[...d.routes].slice(0, 5).join(', ')}` +
        `${d.routes.size > 5 ? ', …' : ''}`,
    );
  }
}

/**
 * Every panel this run opened, so a reader can see what it never reached.
 *
 * The same list `dialogs.mjs` prints, for the same reason: an overlay behind a link, a
 * drag, a hover or a second click is opened by neither sweep, and a silence about it must
 * not read like a clean measure of it.
 */
if (OVERLAYS) {
  const panels = results.flatMap((r) =>
    (r.overlays ?? []).map((o) => ({ ...o, route: r.route || 'dashboard' })),
  );
  console.log(
    `\nEVERY OVERLAY THIS RUN MEASURED: ${panels.length}, on ${PALETTES.length} palettes each\n`,
  );
  for (const o of panels) {
    console.log(
      `  ${o.name || '(unnamed)'} — ${o.signature.split('|')[0]}, role ${o.role ?? 'none'}, ` +
        `${o.targets} target(s), opened from /${o.route} by « ${o.trigger} »`,
    );
  }
  if (!panels.length) {
    console.log('  none, which is a fact about this run before it is one about the app.');
  }
}

const measuredRoutes = results.filter((r) => !r.unmeasured);
console.log(
  `\n${measuredRoutes.length} route(s) measured, ` +
    `${measuredRoutes.reduce((n, r) => n + (r.targets ?? 0), 0)} target(s) found on their ` +
    `last pass, ${measuredRoutes.reduce((n, r) => n + (r.exempt ?? 0), 0)} skipped as parts ` +
    `of an inactive component (WCAG exempts those) and ` +
    `${measuredRoutes.reduce((n, r) => n + (r.unseen ?? 0), 0)} skipped as text clipped out ` +
    `of sight for a screen reader (no eye receives it, so it has no ratio to clear).`,
);

if (writing) {
  const file = join(OUT_DIR, OVERLAYS ? 'contrast-overlays.json' : 'contrast.json');
  await writeFile(file, JSON.stringify({ base: BASE, width: WIDTH, rows, unmeasured }, null, 2));
  console.log(`Rows written to ${file}`);
}

if (stopped) {
  console.error(`\nSTOPPED: ${stopped.message}`);
  process.exitCode = 1;
}
