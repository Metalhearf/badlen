import {
  Fragment,
  useLayoutEffect,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { usePreference } from '../lib/preferences';
import { useMediaQuery } from '../lib/useMediaQuery';

/** The 70/30 the overview has always been laid out with, and what the magnet finds. */
export const DEFAULT_SPLIT = 70;

/**
 * The three-card row's two rules, set so that every card keeps its floor on the narrowest
 * row this layout is drawn on: a 1600 window with the sidebar open and a scrollbar, 1289px.
 */
export const DEFAULT_WIDE = [47, 71];

/**
 * What each panel needs to go on answering its question, in pixels, measured on the
 * running app at card widths stepped from 190 to 560 (`proof/floors*.json`).
 *
 * The curve: its headline figure is the one number this screen exists for and it must
 * never be the thing that truncates, which it is from 408px of card. Below 545px its
 * legend also takes two lines an entry and asks the row for 529px, where 545 and wider
 * need 452, so 545 is what lets the row stay short.
 *
 * The breakdown: a legend row spends 202px on its dot, its share and its amount, and what
 * is left is the name. Every name of the default grouping is whole at 290px of card and
 * one of them is cut at 285. Below that the legend names colours it no longer spells.
 *
 * In pixels and not in percent because that is what the panels run out of: the same 26 %
 * is 189px on a laptop and 422px on a desk screen. The two floors and the gutter come to
 * 851px, so a 1024 window's 728px row keeps the default and the rule travels from 1280.
 */
const CURVE_MIN_PX = 545;
const BREAKDOWN_MIN_PX = 290;
/** The spending list: its longest demonstration name, `Abonnements et téléphonie`, whole. */
const SPENDING_MIN_PX = 360;

interface Layout {
  floors: readonly number[];
  defaults: readonly number[];
}
const TWO_CARDS: Layout = { floors: [CURVE_MIN_PX, BREAKDOWN_MIN_PX], defaults: [DEFAULT_SPLIT] };
const THREE_CARDS: Layout = {
  floors: [CURVE_MIN_PX, BREAKDOWN_MIN_PX, SPENDING_MIN_PX],
  defaults: DEFAULT_WIDE,
};

/**
 * The magnet, in pixels of travel either side of the default: a 28px hold, about the width
 * of the handle itself, so it ends where the handle stops being under the pointer. Wide
 * enough, too, that a quick drag moving some 25px between two frames still lands a sample
 * inside it.
 */
const MAGNET_PX = 14;

/** Tailwind's `lg`, where this row becomes two columns. Below it the panels stack. */
const TWO_COLUMNS = '(min-width: 64rem)';

/** From a 1600px window the spending card joins the row as a third panel. */
export const THREE_COLUMNS = '(min-width: 100rem)';

/** Half of the row's `gap-4`: the handle sits on the centre line of the gutter. */
const HALF_GAP_PX = 8;

/**
 * The row's tracks, the last one `minmax(0, 1fr)` rather than `1fr`.
 *
 * `1fr` is `minmax(auto, 1fr)`, which refuses to take a column under the width of its own
 * contents: the breakdown would stop shrinking at 290px and push the row past the page
 * instead. `grid-cols-10`, what this row was laid out with, is ten `minmax(0, 1fr)`, so
 * this is the behaviour the panels already had and not a new one.
 */
const tracks = (rules: readonly number[]) =>
  [
    ...rules.map((at, i) => `calc(${at - (rules[i - 1] ?? 0)}% - ${(i ? 2 : 1) * HALF_GAP_PX}px)`),
    'minmax(0, 1fr)',
  ].join(' ');

/**
 * How far rule `i` may travel on a row this wide, in percent.
 *
 * Whole percents, because they are also what the handle announces: a bound of 27,3 against
 * an `aria-valuenow` of 27 is a control reporting itself outside its own range.
 *
 * Never past the default on either side: a window too narrow to give every panel its
 * floor leaves the handle where the layout already was, rather than moving a reader's
 * overview for them the moment they resize the window. A neighbouring rule, when there is
 * one, stops this one at the floor of the panel between them.
 */
export function travel(
  width: number,
  i = 0,
  rules: readonly number[] = [],
  layout = TWO_CARDS,
): { min: number; max: number } {
  const fallback = layout.defaults[i]!;
  if (width <= 0) return { min: fallback, max: fallback };
  const asPct = (px: number) => (px / width) * 100;
  const between = (panel: number) => asPct(layout.floors[panel]! + 2 * HALF_GAP_PX);
  // Rounded rule by rule, as the rules themselves are, so the bounds of two neighbours
  // never leave the panel between them short by the rounding.
  const last = layout.defaults.length - 1;
  let lo = Math.ceil(asPct(layout.floors[0]! + HALF_GAP_PX));
  for (let j = 1; j <= i; j++) lo = Math.ceil(lo + between(j));
  let hi = Math.floor(100 - asPct(layout.floors[last + 1]! + HALF_GAP_PX));
  for (let j = last - 1; j >= i; j--) hi = Math.floor(hi - between(j + 1));
  let min = Math.min(fallback, lo);
  let max = Math.max(fallback, hi);
  const before = rules[i - 1];
  const after = rules[i + 1];
  if (before !== undefined) min = Math.max(min, Math.ceil(before + between(i)));
  if (after !== undefined) max = Math.min(max, Math.floor(after - between(i + 1)));
  return { min, max };
}

function clamp(value: unknown, width: number, i: number, rules: readonly number[], layout: Layout) {
  const { min, max } = travel(width, i, rules, layout);
  return Math.min(
    max,
    Math.max(min, Number.isFinite(value) ? (value as number) : layout.defaults[i]!),
  );
}

/**
 * Every rule clamped, left to right and each against the one before it only: a stored pair
 * that no longer fits the row keeps the curve's rule and moves the second.
 */
function settle(values: readonly unknown[], width: number, layout: Layout): number[] {
  const rules: number[] = [];
  layout.defaults.forEach((_, i) => rules.push(clamp(values[i], width, i, rules, layout)));
  return rules;
}

/** Where rule `i` lands for a pointer at `x` over a row starting at `x0`, magnet included. */
export function splitAt(
  x: number,
  x0: number,
  width: number,
  i = 0,
  rules: readonly number[] = [],
  layout = TWO_CARDS,
): number {
  const pct = ((x - x0) / width) * 100;
  const fallback = layout.defaults[i]!;
  const pull = Math.abs(pct - fallback) * (width / 100) < MAGNET_PX;
  return clamp(pull ? fallback : pct, width, i, rules, layout);
}

/**
 * The overview's top row, with a rule the reader can move between each pair of panels:
 * two panels, or three once the window gives the spending card room beside them.
 *
 * The panels arrive as elements rather than as children of a wrapper this component
 * renders, and that is what keeps a drag cheap: the elements are the same objects on every
 * one of this component's own renders, so React skips their subtrees and the pointer moves
 * nothing but a grid template. What redraws is the chart, through the resize its own
 * container observes, which is the redraw the feature is for.
 *
 * Scope is the overview. The same rule would serve the wealth screen and the account tabs;
 * it is one component the day a second row asks for it, not two.
 */
export function OverviewSplit({
  left,
  right,
  third,
}: {
  left: ReactNode;
  right: ReactNode;
  third?: ReactNode;
}) {
  const { t } = useTranslation('wealth');
  const twoColumns = useMediaQuery(TWO_COLUMNS);
  const layout = third ? THREE_CARDS : TWO_CARDS;
  const [split, setSplit] = usePreference('overviewSplit', DEFAULT_SPLIT);
  const [wide, setWide] = usePreference('overviewSplitWide', DEFAULT_WIDE);
  // The rule under the hand and where it is, held locally until the gesture ends: a
  // preference written on every pointer move would be one PATCH per frame.
  const [held, setHeld] = useState<{ i: number; at: number } | null>(null);
  // State and not a ref, because the measurement below has to run again when the node
  // arrives, and a ref assignment re-runs nothing.
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);

  /* The row's own width, which is what the bounds are in pixels of. It changes when the
     window or the sidebar does and never when a split does, so this observer is silent
     for the whole of a drag. Before paint, so a stored split is never clamped to the
     default for one frame and then corrected. */
  useLayoutEffect(() => {
    if (!row) return;
    const measure = () => setWidth(row.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [row]);

  const stored: readonly unknown[] = third ? (Array.isArray(wide) ? wide : []) : [split];
  const rules = settle(
    layout.defaults.map((_, i) => (held?.i === i ? held.at : stored[i])),
    width,
    layout,
  );

  // Whole percents, which is what the server keeps.
  const save = (next: number[]) =>
    third ? setWide(next.map(Math.round)) : setSplit(Math.round(next[0]!));

  const commit = () => {
    if (held === null) return;
    save(rules);
    setHeld(null);
  };

  const drag = (i: number) => (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId) || !row) return;
    const box = row.getBoundingClientRect();
    if (box.width === 0) return;
    setHeld({ i, at: splitAt(e.clientX, box.left, box.width, i, rules, layout) });
  };

  // The default as far as the neighbouring rule lets it come.
  const home = (i: number) => clamp(layout.defaults[i], width, i, rules, layout);

  // No magnet here: an arrow key is already precise, and a dead zone around the default
  // would make two presses in a row announce the same `aria-valuenow`.
  const onKeyDown = (i: number) => (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step && e.key !== 'Home') return;
    e.preventDefault();
    setHeld({
      i,
      at: e.key === 'Home' ? home(i) : clamp(Math.round(rules[i]!) + step, width, i, rules, layout),
    });
  };

  const handle = (i: number) => {
    const at = rules[i]!;
    const { min, max } = travel(width, i, rules, layout);
    /* 48px at rest is the ring's own box below, so the ring encloses exactly what it rings
       instead of standing 4px proud of it at each end. Held, it stops at the corners: the
       card's last `--radius-card` at each end is curve, so a straight line drawn there
       leaves the border it claims to be and stands alone in the empty corner -- 9px of it,
       measured at each end before this (`proof/corners-avant.json`). */
    const mark = `absolute top-1/2 w-px -translate-y-1/2 transition-[height,background-color] duration-150 motion-reduce:transition-none ${
      held?.i === i
        ? 'h-[calc(100%-2*var(--radius-card))] bg-ink'
        : 'h-12 bg-[var(--line-field)] group-hover:bg-ink'
    }`;
    return (
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={t(i ? 'dashboard.splitLabelSpending' : 'dashboard.splitLabel')}
        aria-valuenow={Math.round(at)}
        aria-valuemin={min}
        aria-valuemax={max}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={drag(i)}
        onPointerUp={commit}
        onPointerCancel={commit}
        onKeyDown={onKeyDown(i)}
        // Once per press, auto-repeat included, where `onKeyDown` fires some thirty
        // times a second under a held arrow.
        onKeyUp={commit}
        onDoubleClick={() => {
          setHeld(null);
          save(rules.map((r, j) => (j === i ? home(i) : r)));
        }}
        style={{ left: `${at}%` }}
        className="group absolute inset-y-0 z-10 flex w-6 -translate-x-1/2 cursor-col-resize touch-none items-center justify-center focus-visible:outline-none pointer-coarse:w-9"
      >
        {/* The house ring, on the marks rather than on the column the hand works:
            ringing the whole 24 by 640 painted 2 700px² of `--brand` for a resting
            statement of 96. The hit area itself does not move. */}
        <span
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 h-12 w-4 -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-sm)] group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-brand"
        />
        {/* Nothing is drawn in the gutter: the two facing card borders take a stronger
            ink over part of their own length, and that is the whole handle.

            18px and not the gutter's 16, because each card draws its border inside its
            own box. The marks are offset whole pixels inside an even-width envelope and
            never translated: a 1px rule landing on a half pixel is painted across two
            columns at half strength, which costs it most of its contrast.

            `--line-field` and not the cards' `--line`: a mark that is the entire
            statement that there is something to work here owes 3:1 either side of it
            (WCAG 1.4.11), which is the floor index.css gives that token. */}
        <span aria-hidden className="absolute inset-y-0 left-1/2 w-[18px] -translate-x-1/2">
          <span className={`${mark} left-0`} />
          <span className={`${mark} right-0`} />
        </span>
      </div>
    );
  };

  return (
    <div
      ref={setRow}
      /* One height for the row, and the panels fit into it. Every one of them grows as it
         narrows -- the curve wraps its header and its legend, the breakdown stacks its own
         header -- so a row that simply stretched to its tallest panel walked the whole page
         up and down under the reader's hand: 806px of row with the rule far left against
         532px far right, measured at 1920 (`proof/before.json`). The floor is what the
         narrowest curve the rules allow needs above its chart, plus the 10rem the chart
         keeps, and on three cards what the spending's ten rows need; what gives inside the
         curve is the chart, and inside the two others the legend, which scrolls. A minimum
         rather than a height, so a reader whose figures run longer than the demonstration's
         gets a taller row instead of a clipped one. */
      className={`relative grid grid-cols-1 items-stretch gap-4 ${third ? 'lg:min-h-125' : 'lg:min-h-117'}`}
      style={twoColumns ? { gridTemplateColumns: tracks(rules) } : undefined}
    >
      {[left, right, third].map(
        (panel, i) =>
          panel && (
            <Fragment key={i}>
              {panel}
              {/* Absent below `lg`, not hidden: a vertical rule between stacked panels
                  splits nothing, and a keyboard still reaches an element that is only
                  invisible. */}
              {twoColumns && i < rules.length && handle(i)}
            </Fragment>
          ),
      )}
    </div>
  );
}
