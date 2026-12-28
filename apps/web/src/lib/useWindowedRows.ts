import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { FocusEvent } from 'react';

/** Below this many rows everything is drawn: a window would only add its bookkeeping. */
const WINDOW_FROM = 60;
/** How far past each edge of the screen rows stay drawn, so a fling or a Tab lands on drawn rows. */
const OVERSCAN_PX = 600;
/** The scroll is read in steps this tall, so a list is drawn again per step, not per frame. */
const STEP_PX = 120;
/** A row's height before any has been measured: one table row with its account line. */
const FIRST_GUESS_PX = 72;

/** A row to draw, by its index, or the height of the rows between two drawn ones. */
type Slot = number | { gap: number; from: number };

/**
 * Which rows of a long list to draw: those within `OVERSCAN_PX` of the screen, the rows a
 * reader has open or focused, and spacers standing for the others so the scrollbar still
 * spans the whole list.
 *
 * `scroll` names what scrolls. A box of its own (the table) passes its restored-scroll
 * props (`useRestoredScroll`) and gets `ref` and `onScroll` back for that box. A list that
 * moves with the page (the records on a phone) passes `'page'` and puts `ref` on the
 * element holding the list.
 *
 * Rows differ in height (a note, a charge line), so each is measured once drawn and the
 * rest count as the average of those measured: the scrollbar is approximate until the
 * reader has been through the list.
 *
 * `keep` is a row with an editor open, and the row holding the focus stays drawn too:
 * unmounting either would drop what was typed, or the focus, while the reader scrolls.
 */
export function useWindowedRows(
  ids: readonly string[],
  keep: string | null | undefined,
  scroll:
    | 'page'
    | {
        ref: (el: HTMLElement | null) => void;
        onScroll: (e: { currentTarget: HTMLElement }) => void;
      },
) {
  const page = scroll === 'page';
  const windowed = ids.length > WINDOW_FROM;
  const target = useRef<HTMLElement | null>(null);
  const heights = useRef(new Map<string, number>());
  const drawnRows = useRef(new Map<string, HTMLElement>());
  const resized = useRef(false);
  const [, remeasure] = useReducer((n: number) => n + 1, 0);
  const [view, setView] = useState({ top: 0, height: 0 });
  const [focused, setFocused] = useState<string | null>(null);

  const read = useCallback(() => {
    const el = target.current;
    if (!el) return;
    const raw = page ? -el.getBoundingClientRect().top : el.scrollTop;
    const next = {
      top: Math.floor(raw / STEP_PX) * STEP_PX,
      height: page ? window.innerHeight : el.clientHeight,
    };
    setView((prev) => (prev.top === next.top && prev.height === next.height ? prev : next));
  }, [page]);

  // Stable, or React detaches and reattaches it on every render and `read` renders again.
  const restore = page ? undefined : scroll.ref;
  const ref = useCallback(
    (el: HTMLElement | null) => {
      target.current = el;
      restore?.(el);
      if (el) read();
    },
    [read, restore],
  );
  const onScroll = page
    ? undefined
    : (e: { currentTarget: HTMLElement }) => {
        scroll.onScroll(e);
        read();
      };

  useEffect(() => {
    if (!page || !windowed) return;
    window.addEventListener('scroll', read, { passive: true });
    window.addEventListener('resize', read);
    return () => {
      window.removeEventListener('scroll', read);
      window.removeEventListener('resize', read);
    };
  }, [page, windowed, read]);

  const measure = useCallback((id: string, el: HTMLElement | null) => {
    if (!el) {
      drawnRows.current.delete(id);
      return;
    }
    drawnRows.current.set(id, el);
    const h = el.offsetHeight;
    if (h > 0 && heights.current.get(id) !== h) {
      heights.current.set(id, h);
      resized.current = true;
    }
  }, []);

  // Rows drawn for the first time change what the spacers add up to: drawn again before paint.
  useLayoutEffect(() => {
    if (!resized.current) return;
    resized.current = false;
    remeasure();
  });

  const onFocus = (e: FocusEvent) => {
    for (const [id, el] of drawnRows.current) {
      if (el.contains(e.target)) return setFocused(id);
    }
  };

  let slots: Slot[];
  if (!windowed) {
    slots = ids.map((_, i) => i);
  } else {
    const known = [...heights.current.values()];
    const guess = known.length ? known.reduce((a, b) => a + b, 0) / known.length : FIRST_GUESS_PX;
    const tops = [0];
    for (const id of ids) tops.push(tops.at(-1)! + (heights.current.get(id) ?? guess));
    const shown = view.height || (page ? window.innerHeight : 512);
    const low = view.top - OVERSCAN_PX;
    const high = view.top + STEP_PX + shown + OVERSCAN_PX;
    const drawn = new Set<number>();
    ids.forEach((_, i) => tops[i + 1]! >= low && tops[i]! <= high && drawn.add(i));
    for (const id of [keep, focused]) {
      const i = id ? ids.indexOf(id) : -1;
      if (i >= 0) drawn.add(i);
    }
    slots = [];
    let next = 0;
    for (const i of [...drawn].sort((a, b) => a - b)) {
      if (i > next) slots.push({ gap: tops[i]! - tops[next]!, from: next });
      slots.push(i);
      next = i + 1;
    }
    if (next < ids.length) slots.push({ gap: tops[ids.length]! - tops[next]!, from: next });
  }

  return {
    windowed,
    slots,
    ref,
    onScroll,
    onFocus: windowed ? onFocus : undefined,
    measure: windowed ? measure : undefined,
  };
}
