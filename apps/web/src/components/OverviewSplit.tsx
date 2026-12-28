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

/** Defaults that keep every card's floor on the narrowest row drawn: 1289px. */
export const DEFAULT_WIDE = [47, 71];

/**
 * Floors in pixels, measured on the running app, since a percentage is 189px on a laptop
 * and 422px on a desk screen. 545 keeps the curve's figure whole and its legend on one
 * line an entry; 328 keeps every default breakdown name whole (`Obligations et prêts`
 * needs 327).
 */
const CURVE_MIN_PX = 545;
const BREAKDOWN_MIN_PX = 328;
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

/** Snap distance either side of the default: about the handle's width, wide enough for a fast drag. */
const MAGNET_PX = 14;

/** Tailwind's `lg`, where this row becomes two columns. Below it the panels stack. */
const TWO_COLUMNS = '(min-width: 64rem)';

/** Half of the row's `gap-4`: the handle sits on the centre line of the gutter. */
const HALF_GAP_PX = 8;

/** `minmax(0, 1fr)`, not `1fr`, which would refuse to shrink below its contents. */
const tracks = (rules: readonly number[]) =>
  [
    ...rules.map((at, i) => `calc(${at - (rules[i - 1] ?? 0)}% - ${(i ? 2 : 1) * HALF_GAP_PX}px)`),
    'minmax(0, 1fr)',
  ].join(' ');

/**
 * How far rule `i` may travel, in whole percents as `aria-valuenow` announces. Never past
 * the default, so a resize never moves a reader's layout for them.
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
  // Rounded per rule, so neighbours never leave the panel between them short.
  const last = layout.defaults.length - 1;
  let lo = Math.ceil(asPct(layout.floors[0]! + HALF_GAP_PX));
  for (let j = 1; j <= i; j++) lo = Math.ceil(lo + between(j));
  let hi = Math.floor(100 - asPct(layout.floors[last + 1]! + HALF_GAP_PX));
  for (let j = last - 1; j >= i; j--) hi = Math.floor(hi - between(j + 1));
  const home = lo <= hi ? Math.min(Math.max(fallback, lo), hi) : fallback;
  let min = Math.min(home, lo);
  let max = Math.max(home, hi);
  const before = rules[i - 1];
  const after = rules[i + 1];
  if (before !== undefined) min = Math.max(min, Math.ceil(before + between(i)));
  if (after !== undefined) max = Math.min(max, Math.floor(after - between(i + 1)));
  return { min, max };
}

function homeAt(width: number, i: number, layout: Layout): number {
  const { min, max } = travel(width, i, [], layout);
  return Math.min(max, Math.max(min, layout.defaults[i]!));
}

function clamp(value: unknown, width: number, i: number, rules: readonly number[], layout: Layout) {
  const { min, max } = travel(width, i, rules, layout);
  return Math.min(
    max,
    Math.max(min, Number.isFinite(value) ? (value as number) : homeAt(width, i, layout)),
  );
}

/** Each rule clamped against the one before it, so the curve's rule survives a stored split that no longer fits. */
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
 * The overview's top row, with a draggable rule between panels. The panels arrive as
 * stable elements, so a drag re-renders only the grid template.
 */
export function OverviewSplit({
  left,
  right,
  third,
  lower,
}: {
  left: ReactNode;
  right: ReactNode;
  third?: ReactNode;
  /** A second row on the same two tracks, so its right card is as wide as `right` above it. */
  lower?: ReactNode;
}) {
  const { t } = useTranslation('wealth');
  const twoColumns = useMediaQuery(TWO_COLUMNS);
  const layout = third ? THREE_CARDS : TWO_CARDS;
  const [split, setSplit] = usePreference('overviewSplit', DEFAULT_SPLIT);
  const [wide, setWide] = usePreference('overviewSplitWide', DEFAULT_WIDE);
  // Held locally during the gesture: one PATCH per frame otherwise.
  const [held, setHeld] = useState<{ i: number; at: number } | null>(null);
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

  // No magnet for keys: two presses would announce the same value.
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
    /* Held, the marks stop short of the cards' rounded corners. */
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
        // Once per press, not per auto-repeated keydown.
        onKeyUp={commit}
        onDoubleClick={() => {
          setHeld(null);
          save(rules.map((r, j) => (j === i ? home(i) : r)));
        }}
        style={{ left: `${at}%` }}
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
  };

  return (
    <>
      <div
        ref={setRow}
        /* A fixed minimum height, so dragging does not move the page; the chart and legends give. */
        className={`relative grid grid-cols-1 items-stretch gap-4 ${third ? 'lg:min-h-125' : 'lg:min-h-117'}`}
        style={twoColumns ? { gridTemplateColumns: tracks(rules) } : undefined}
      >
        {[left, right, third].map(
          (panel, i) =>
            panel && (
              <Fragment key={i}>
                {panel}
                {twoColumns && i < rules.length && handle(i)}
              </Fragment>
            ),
        )}
      </div>
      {lower && (
        <div
          className="grid grid-cols-1 gap-4"
          style={twoColumns ? { gridTemplateColumns: tracks(rules) } : undefined}
        >
          {lower}
        </div>
      )}
    </>
  );
}
