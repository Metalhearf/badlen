import {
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
 * What each panel needs to go on answering its question, in pixels, measured on the
 * running app at card widths stepped from 190 to 560 (`proof/floors*.json`).
 *
 * The curve: its headline figure is the one number this screen exists for and it must
 * never be the thing that truncates. The demonstration's `243 896,26 €` asks 330px of its
 * own line, and the card spends 78 of its width on padding, the gap and the masking
 * button, so the figure is whole from 408px of card and clipped below it.
 *
 * The breakdown: a legend row spends 202px on its dot, its share and its amount, and what
 * is left is the name. Every name of the default grouping is whole at 290px of card and
 * one of them is cut at 285. Below that the legend names colours it no longer spells.
 *
 * In pixels and not in percent because that is what the panels run out of: the same 26 %
 * is 189px on a laptop and 422px on a desk screen. The two floors and the gutter come to
 * 712px, which a 1024 window's 728px row still holds, so the rule travels at every width
 * this row is drawn at.
 */
const CURVE_MIN_PX = 410;
const BREAKDOWN_MIN_PX = 290;

/**
 * The magnet, in pixels of travel either side of the default: a 28px hold, about the width
 * of the handle itself, so it ends where the handle stops being under the pointer. Wide
 * enough, too, that a quick drag moving some 25px between two frames still lands a sample
 * inside it.
 */
const MAGNET_PX = 14;

/** Tailwind's `lg`, where this row becomes two columns. Below it the panels stack. */
const TWO_COLUMNS = '(min-width: 64rem)';

/** Half of the row's `gap-4`: the handle sits on the centre line of the gutter. */
const HALF_GAP_PX = 8;

/**
 * The row's two tracks, the right one `minmax(0, 1fr)` rather than `1fr`.
 *
 * `1fr` is `minmax(auto, 1fr)`, which refuses to take a column under the width of its own
 * contents: the breakdown would stop shrinking at 290px and push the row past the page
 * instead. `grid-cols-10`, what this row was laid out with, is ten `minmax(0, 1fr)`, so
 * this is the behaviour the panels already had and not a new one.
 */
const tracks = (split: number) => `calc(${split}% - ${HALF_GAP_PX}px) minmax(0, 1fr)`;

/**
 * How far the rule may travel on a row this wide, in percent.
 *
 * Whole percents, because they are also what the handle announces: a bound of 27,3 against
 * an `aria-valuenow` of 27 is a control reporting itself outside its own range.
 *
 * Never past the default on either side: a window too narrow to give both panels their
 * floor leaves the handle where the layout already was, rather than moving a reader's
 * overview for them the moment they resize the window.
 */
export function travel(width: number): { min: number; max: number } {
  if (width <= 0) return { min: DEFAULT_SPLIT, max: DEFAULT_SPLIT };
  const asPct = (px: number) => (px / width) * 100;
  return {
    min: Math.min(DEFAULT_SPLIT, Math.ceil(asPct(CURVE_MIN_PX + HALF_GAP_PX))),
    max: Math.max(DEFAULT_SPLIT, Math.floor(asPct(width - BREAKDOWN_MIN_PX - HALF_GAP_PX))),
  };
}

function clamp(value: number, width: number): number {
  const { min, max } = travel(width);
  if (!Number.isFinite(value)) return DEFAULT_SPLIT;
  return Math.min(max, Math.max(min, value));
}

/** Where the rule lands for a pointer at `x` over a row starting at `x0`, magnet included. */
export function splitAt(x: number, x0: number, width: number): number {
  const pct = ((x - x0) / width) * 100;
  const pull = Math.abs(pct - DEFAULT_SPLIT) * (width / 100) < MAGNET_PX;
  return clamp(pull ? DEFAULT_SPLIT : pct, width);
}

/**
 * The overview's top row, with the rule between its two panels the reader can move.
 *
 * The panels arrive as elements rather than as children of a wrapper this component
 * renders, and that is what keeps a drag cheap: the elements are the same objects on every
 * one of this component's own renders, so React skips both subtrees and the pointer moves
 * nothing but a grid template. What redraws is the chart, through the resize its own
 * container observes, which is the redraw the feature is for.
 *
 * Scope is the overview. The same rule would serve the wealth screen and the account tabs;
 * it is one component the day a second row asks for it, not two.
 */
export function OverviewSplit({ left, right }: { left: ReactNode; right: ReactNode }) {
  const { t } = useTranslation('wealth');
  const twoColumns = useMediaQuery(TWO_COLUMNS);
  const [stored, setStored] = usePreference('overviewSplit', DEFAULT_SPLIT);
  // The value under the hand, held locally until the gesture ends: a preference written on
  // every pointer move would be one PATCH per frame.
  const [held, setHeld] = useState<number | null>(null);
  // State and not a ref, because the measurement below has to run again when the node
  // arrives, and a ref assignment re-runs nothing.
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);

  /* The row's own width, which is what the bounds are in pixels of. It changes when the
     window or the sidebar does and never when the split does, so this observer is silent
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

  const split = clamp(held ?? stored, width);
  const { min, max } = travel(width);

  const commit = () => {
    if (held === null) return;
    setStored(held);
    setHeld(null);
  };

  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId) || !row) return;
    const box = row.getBoundingClientRect();
    if (box.width === 0) return;
    setHeld(splitAt(e.clientX, box.left, box.width));
  };

  // No magnet here: an arrow key is already precise, and a dead zone around the default
  // would make two presses in a row announce the same `aria-valuenow`.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step && e.key !== 'Home') return;
    e.preventDefault();
    setHeld((prev) =>
      e.key === 'Home' ? DEFAULT_SPLIT : clamp(Math.round(prev ?? split) + step, width),
    );
  };

  return (
    <div
      ref={setRow}
      /* One height for the row, and the panels fit into it. Both of them grow as they
         narrow -- the curve wraps its header onto four rows and its legend into one
         column, the breakdown stacks its own header -- so a row that simply stretched to
         its tallest panel walked the whole page up and down under the reader's hand:
         806px of row with the rule far left against 532px far right, measured at 1920
         (`proof/before.json`). 40rem is what the narrowest curve this rule allows needs
         above its chart, plus the 10rem the chart keeps; what gives inside that card is
         the chart, which is the one elastic thing on it. A minimum rather than a height,
         so a reader whose legend runs longer than the demonstration's gets a taller row
         instead of a clipped one. */
      className="relative grid grid-cols-1 items-stretch gap-4 lg:min-h-160"
      style={twoColumns ? { gridTemplateColumns: tracks(split) } : undefined}
    >
      {left}
      {/* Absent below `lg`, not hidden: a vertical rule between stacked panels splits
          nothing, and a keyboard still reaches an element that is only invisible. */}
      {twoColumns && (
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={t('dashboard.splitLabel')}
          aria-valuenow={Math.round(split)}
          aria-valuemin={min}
          aria-valuemax={max}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={drag}
          onPointerUp={commit}
          onPointerCancel={commit}
          onKeyDown={onKeyDown}
          // Once per press, auto-repeat included, where `onKeyDown` fires some thirty
          // times a second under a held arrow.
          onKeyUp={commit}
          onDoubleClick={() => {
            setHeld(null);
            setStored(DEFAULT_SPLIT);
          }}
          style={{ left: `${split}%` }}
          className="group absolute inset-y-0 z-10 flex w-6 -translate-x-1/2 cursor-col-resize touch-none items-center justify-center rounded-[var(--radius-sm)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:w-11"
        >
          {/* The lane: the gutter itself, lit for as long as the rule is pointed at or
              held. What changes is the ground the stop stands on, never the weight of a
              line, so the panels either side are drawn the same at every step. */}
          <span
            aria-hidden
            className={`absolute inset-y-0 w-4 rounded-[var(--radius-sm)] bg-brand-soft shadow-[inset_0_0_0_1px_var(--brand)] transition-opacity duration-150 motion-reduce:transition-none ${
              held === null ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'
            }`}
          />
          {/* The stop, which is the whole of the resting state: a sliver of the panels' own
              material standing in the gutter, scored across like something made to be
              gripped.

              Its edge is drawn in `--line-field` and not in `--line-strong`, for the
              reason index.css gives that token: an outline that is the entire statement
              that there is something to work here owes 3:1 against the grounds either
              side of it (WCAG 1.4.11). Measured on the twenty-four palettes in both
              schemes (`proof/audit.json`), `--line-strong` on paper is 1.43:1 on the
              default one and under 3:1 on twenty-two of them; `--line-field` holds 3.24:1
              at its worst. Every other rule on this row separates and says nothing, and
              keeps `--line`. */}
          <span
            aria-hidden
            className="relative flex h-10 w-2.5 flex-col items-center justify-center gap-1 rounded-[3px] bg-surface shadow-[inset_0_0_0_1px_var(--line-field)]"
          >
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className={`h-px w-1.5 transition-colors duration-150 motion-reduce:transition-none ${
                  held === null ? 'bg-[var(--line-field)] group-hover:bg-brand' : 'bg-brand'
                }`}
              />
            ))}
          </span>
        </div>
      )}
      {right}
    </div>
  );
}
