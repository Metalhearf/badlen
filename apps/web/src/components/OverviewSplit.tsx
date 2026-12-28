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
 * Floors in pixels, measured on the running app, since a percentage is 189px on a laptop
 * and 422px on a desk screen. 545 keeps the curve's figure whole and its legend on one
 * line an entry; 328 keeps every default breakdown name whole (`Obligations et prêts`
 * needs 327).
 */
const CURVE_MIN_PX = 545;
const BREAKDOWN_MIN_PX = 328;

/** Snap distance either side of the default: about the handle's width, wide enough for a fast drag. */
const MAGNET_PX = 14;

/** Tailwind's `lg`, where this row becomes two columns. Below it the panels stack. */
const TWO_COLUMNS = '(min-width: 64rem)';

/** Half of the row's `gap-4`: the handle sits on the centre line of the gutter. */
const HALF_GAP_PX = 8;

/**
 * How far the rule may travel, in whole percents as `aria-valuenow` announces. Never past
 * the default, so a resize never moves a reader's layout for them.
 */
export function travel(width: number): { min: number; max: number } {
  if (width <= 0) return { min: DEFAULT_SPLIT, max: DEFAULT_SPLIT };
  const asPct = (px: number) => (px / width) * 100;
  const lo = Math.ceil(asPct(CURVE_MIN_PX + HALF_GAP_PX));
  const hi = Math.floor(100 - asPct(BREAKDOWN_MIN_PX + HALF_GAP_PX));
  const home = lo <= hi ? Math.min(Math.max(DEFAULT_SPLIT, lo), hi) : DEFAULT_SPLIT;
  return { min: Math.min(home, lo), max: Math.max(home, hi) };
}

function clamp(value: unknown, width: number): number {
  const { min, max } = travel(width);
  return Math.min(max, Math.max(min, Number.isFinite(value) ? (value as number) : DEFAULT_SPLIT));
}

/** Where the rule lands for a pointer at `x` over a row starting at `x0`, magnet included. */
export function splitAt(x: number, x0: number, width: number): number {
  const pct = ((x - x0) / width) * 100;
  const pull = Math.abs(pct - DEFAULT_SPLIT) * (width / 100) < MAGNET_PX;
  return clamp(pull ? DEFAULT_SPLIT : pct, width);
}

/**
 * The overview's top row, with a draggable rule between the curve and the breakdown. The
 * panels arrive as stable elements, so a drag re-renders only the grid template.
 */
export function OverviewSplit({ left, right }: { left: ReactNode; right: ReactNode }) {
  const { t } = useTranslation('wealth');
  const twoColumns = useMediaQuery(TWO_COLUMNS);
  const [split, setSplit] = usePreference('overviewSplit', DEFAULT_SPLIT);
  // Held locally during the gesture: one PATCH per frame otherwise.
  const [held, setHeld] = useState<number | null>(null);
  // State, not a ref, so the measurement reruns when the node arrives.
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);

  // Before paint, so a stored split is never shown clamped for a frame.
  useLayoutEffect(() => {
    if (!row) return;
    const measure = () => setWidth(row.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [row]);

  const rule = clamp(held ?? split, width);

  // Whole percents, which is what the server keeps.
  const commit = () => {
    if (held === null) return;
    setSplit(Math.round(rule));
    setHeld(null);
  };

  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId) || !row) return;
    const box = row.getBoundingClientRect();
    if (box.width === 0) return;
    setHeld(splitAt(e.clientX, box.left, box.width));
  };

  // No magnet for keys: two presses would announce the same value.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step && e.key !== 'Home') return;
    e.preventDefault();
    setHeld(e.key === 'Home' ? clamp(DEFAULT_SPLIT, width) : clamp(Math.round(rule) + step, width));
  };

  const { min, max } = travel(width);
  /* Held, the marks stop short of the cards' rounded corners. */
  const mark = `absolute top-1/2 w-px -translate-y-1/2 transition-[height,background-color] duration-150 motion-reduce:transition-none ${
    held !== null
      ? 'h-[calc(100%-2*var(--radius-card))] bg-ink'
      : 'h-12 bg-[var(--line-field)] group-hover:bg-ink'
  }`;
  const handle = (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={t('dashboard.splitLabel')}
      aria-valuenow={Math.round(rule)}
      aria-valuemin={min}
      aria-valuemax={max}
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={drag}
      onPointerUp={commit}
      onPointerCancel={commit}
      onKeyDown={onKeyDown}
      // Once per press, not per auto-repeated keydown.
      onKeyUp={commit}
      onDoubleClick={() => {
        setHeld(null);
        setSplit(DEFAULT_SPLIT);
      }}
      style={{ left: `${rule}%` }}
      className="group absolute inset-y-0 z-10 flex w-6 -translate-x-1/2 cursor-col-resize touch-none items-center justify-center focus-visible:outline-none pointer-coarse:w-9"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-12 w-4 -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-sm)] group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-brand"
      />
      {/* The handle is the two facing borders inked stronger, in `--line-field` for 3:1;
        whole-pixel offsets, since a half-pixel rule loses its contrast. */}
      <span aria-hidden className="absolute inset-y-0 left-1/2 w-[18px] -translate-x-1/2">
        <span className={`${mark} left-0`} />
        <span className={`${mark} right-0`} />
      </span>
    </div>
  );

  return (
    <div
      ref={setRow}
      /* A fixed minimum height, so dragging does not move the page; the chart and legends give. */
      className="relative grid grid-cols-1 items-stretch gap-4 lg:min-h-117"
      style={
        twoColumns
          ? { gridTemplateColumns: `calc(${rule}% - ${HALF_GAP_PX}px) minmax(0, 1fr)` }
          : undefined
      }
    >
      {left}
      {twoColumns && handle}
      {right}
    </div>
  );
}
