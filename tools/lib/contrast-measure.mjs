/**
 * The arithmetic of a contrast sweep: what runs INSIDE the page to find what is worth
 * measuring, and to read the colours off it.
 *
 * It is one exported function because that is how it travels: Playwright serialises the
 * function's source and evaluates it in the page, so it may close over nothing and import
 * nothing. Everything it needs is a browser global.
 *
 * Two sweeps call it. `tools/contrast.mjs` measures the application on twenty-four
 * palettes; `tools/docs-contrast.mjs` measures the documentation site in its two modes.
 * They walk different things and report differently, and they agree on what a contrast is
 * -- which is the whole reason this is a file rather than a copy.
 */

/**
 * What runs INSIDE the page, twice per palette: once to find what is worth measuring,
 * then once per palette to read the colours off it.
 *
 * Split in two because the walk is the expensive half. Finding the targets on a 9 000 px
 * page costs a `Range` per text node and a `getComputedStyle` per ancestor; reading a
 * colour off an element already found costs one `getComputedStyle`. Twenty-four palettes
 * of the first would be minutes a page.
 */
export function installMeasure() {
  const W = {};
  window.__contrast = W;

  /**
   * Colour is animated here, and a measure taken mid-animation is a colour nobody ever
   * sees. Thirty-six components carry a `transition-colors`, so swapping the palette
   * starts hundreds of 160 ms fades at once and `getComputedStyle` faithfully returns
   * whatever frame it lands on: a dark surface under the light palette's ink caught halfway
   * to the dark one reads as 1.01:1. Killed rather than waited out: a wait is a guess at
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
   * over white surfaces as a `#999999` backdrop with ink measured against it at 1.63:1 on
   * twelve palettes.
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

  /** Every colour space a stop can be written in, not just `rgb`: see `parse`. */
  const STOP = /(?:rgba?|hsla?|oklab|oklch|lab|lch|hwb|color)\([^)]*\)|#[0-9a-f]{3,8}\b/gi;

  const PSEUDOS = ['::before', '::after'];

  /**
   * True when a pseudo-element is a layer painted behind its host and covering it: a
   * negative z-index, and `inset` at zero or below on all four sides.
   *
   * Both conditions are what the style alone can answer. A positioned pseudo-element at
   * `z-index: auto` paints OVER the text of its host, so compositing it into the ground
   * would read a cover as a backdrop; and one placed by its own size (a dot, a caret, a
   * 2 px rule) covers a corner of its host, with nothing in the style saying whether a
   * given letter sits over it. shortcut: a partial layer behind text is measured against
   * the surface under it, as a background image's own stops already are. Lift it the day
   * one of them is a ground a reader actually reads a word against.
   */
  const behindItsHost = (s) =>
    (s.position === 'absolute' || s.position === 'fixed') &&
    Number(s.zIndex) < 0 &&
    ['top', 'right', 'bottom', 'left'].every((side) => parseFloat(s[side]) <= 0);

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
   * A background *image* has no single colour, and filing every element under one as
   * unmeasurable files 168 components on one page: the paper texture is a `radial-gradient`
   * of half-pixel dots over the whole document, and a measure that gives up there gives up
   * on everything. So the composited colour stands (the dots cover a fraction of a percent
   * of the surface), and the image's own colour stops come back as `alternatives`, measured
   * separately and reported as a risk rather than as a finding. A half-pixel dot is not what
   * a reader reads a letter against; a hero gradient covering a card is, and that is the case
   * this keeps visible.
   *
   * A pseudo-element is nobody's parent, so the chain is also asked for the layers each of
   * its links paints with `::before` and `::after`. The page's own wash is three of them
   * and is the ground every letter the cards do not cover is read against; walking only
   * `parentElement` went through it and kept answering `--paper`.
   */
  const backdrop = (el) => {
    const chain = [];
    for (let p = el; p; p = p.parentElement) chain.push(p);
    chain.reverse();

    let colour = { r: 255, g: 255, b: 255, a: 1 };
    const alternatives = [];
    let imaged = null;
    let opacity = 1;
    const paint = (s, fade) => {
      const bg = parse(s.backgroundColor);
      if (bg && bg.a > 0) {
        // An opaque layer hides the images below it, so their stops are not colours any
        // letter above is read against: the paper texture under a card is under the card.
        if (bg.a * fade > 0.995) {
          alternatives.length = 0;
          imaged = null;
        }
        colour = over({ ...bg, a: bg.a * fade }, colour);
      }
      if (!s.backgroundImage || s.backgroundImage === 'none') return;
      imaged = s.backgroundImage.slice(0, 60);
      for (const stop of s.backgroundImage.matchAll(STOP)) {
        const c = parse(stop[0]);
        if (c && c.a > 0.05) alternatives.push(over({ ...c, a: c.a * fade }, colour));
      }
    };
    for (const p of chain) {
      const s = getComputedStyle(p);
      const own = Number(s.opacity);
      if (!Number.isNaN(own) && own < 1) opacity *= own;
      paint(s, opacity);
      for (const pseudo of PSEUDOS) {
        const ps = getComputedStyle(p, pseudo);
        if (ps.content === 'none' || !behindItsHost(ps)) continue;
        const fade = Number(ps.opacity);
        paint(ps, opacity * (Number.isNaN(fade) ? 1 : fade));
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
   * and without this exemption every control greyed out that way is a finding: a disabled
   * Save button reads 1.33:1 on all twenty-four palettes, and it is not a defect.
   */
  const inactive = (el) => {
    for (let p = el; p; p = p.parentElement) {
      if (p.disabled === true) return true;
      // `inert` is the page saying the same thing of a whole region: the demo's veiled cards.
      if (p.hasAttribute && p.hasAttribute('inert')) return true;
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
   * no ratio to clear.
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

  /**
   * `visible`, counting what it turns away.
   *
   * A target nothing paints has no contrast to read, and dropping it is right; dropping it
   * silently is what let the front page report 24 clean targets out of 369, every other one
   * held at `opacity: 0` by a scroll appearance. The count travels with the report.
   */
  const painted = (el) => {
    if (visible(el)) return true;
    W.invisible += 1;
    return false;
  };

  W.collect = () => {
    const targets = [];
    const root = W.scope ?? document.body;
    W.exempt = 0;
    W.unseen = 0;
    W.invisible = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.textContent || '').trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName)) continue;
      if (!painted(el)) continue;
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
      if (!painted(el)) continue;
      if (inactive(el)) {
        W.exempt += 1;
        continue;
      }
      targets.push({ el, kind: 'ui', sample: `${el.tagName.toLowerCase()} border` });
    }

    W.selfPainted = [];
    for (const el of root.querySelectorAll('svg')) {
      if (!painted(el)) continue;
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
      invisible: W.invisible,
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

/**
 * A ground painted by nothing but an ancestor's pseudo-element, and the ink that fails on
 * it: `#555` is 7.45:1 on the white a walk of `parentElement` composites, and 2.53:1 on the
 * black the page really paints.
 *
 * Both sweeps run this before they measure anything, because this is the one failure that
 * does not look like one: a measure blind to those layers reports a clean page rather than
 * an error, which is what it did on the twenty-four palettes the day the room landed.
 */
const HIDDEN_GROUND =
  '<style>html{background:#fff}' +
  "body::before{content:'';position:fixed;inset:0;z-index:-1;background:#111}" +
  'p{color:#555;font-size:16px}</style><p>ink over a layer no ancestor carries</p>';

export async function assertReadsPseudoGrounds(page) {
  await page.setContent(HIDDEN_GROUND);
  await page.evaluate(installMeasure);
  const findings = await page.evaluate(() => {
    window.__contrast.collect();
    return window.__contrast.measure().findings;
  });
  if (findings.length !== 1) {
    throw new Error(
      `self-check: the measure read ${findings.length} finding(s) on a fixture built to ` +
        `have exactly one, a ground painted only by an ancestor's pseudo-element. Every ` +
        `colour this run would report is measured against a surface that is not there.`,
    );
  }
}
