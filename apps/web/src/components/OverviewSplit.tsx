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
 * What each panel needs to go on answering its question, in pixels, measured on the running
 * app at 1024, 1280, 1440 and 1920.
 *
 * The curve: under some 290px its card is more header than chart, the controls taking a
 * fifth wrapped row, and the date axis is down to three labels.
 *
 * The breakdown: a legend row spends 202px on its dot, its share and its amount, and what
 * is left is the name. At 240 the name is abbreviated and still there, its full form in the
 * row's `title`; below it there is none at all, and under 160px the card stops fitting and
 * pushes the whole page into a horizontal scroll.
 *
 * In pixels and not in percent because that is what the panels run out of: the same 26 % is
 * 189px on a laptop and 422px on a desk screen. At 1024 the layout as it shipped already
 * draws the breakdown at 206, under its own floor, and `travel` answers that by letting the
 * rule give it room and never take more away.
 */
const CURVE_MIN_PX = 300;
const BREAKDOWN_MIN_PX = 240;

/**
 * The magnet, in pixels of travel either side of the default: a 28px hold, about the width
 * of the handle itself, so it ends where the handle stops being under the pointer. Wide
 * enough, too, that a quick drag moving some 25px between two frames still lands a sample
 * inside it.
 */
const MAGNET_PX = 14;

/** Tailwind's `lg`, where this row becomes two columns. Below it the panels stack. */
const TWO_COLUMNS = '(min-width: 64rem)';

/** Half of the row's `gap-6`: the handle sits on the centre line of the gutter. */
const HALF_GAP_PX = 12;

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
      className="relative grid grid-cols-1 items-stretch gap-6"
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
          className="group absolute inset-y-0 z-10 flex w-6 -translate-x-1/2 cursor-col-resize touch-none items-center justify-center rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:w-11"
        >
          <span
            className={`rounded-full transition-all duration-150 motion-reduce:transition-none ${
              held === null
                ? 'h-16 w-0.5 bg-line group-hover:h-24 group-hover:w-1 group-hover:bg-brand'
                : 'h-24 w-1 bg-brand'
            }`}
          />
        </div>
      )}
      {right}
    </div>
  );
}
