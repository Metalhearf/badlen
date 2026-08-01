import { clsx } from 'clsx';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** Gap the card keeps from the edge of the viewport. Matches the `max-w` below, so a
 *  card wide enough to be capped lands exactly between the two margins. */
const EDGE = 16;
/** Gap between the trigger and the card. */
const GAP = 8;

/** Where the card ended up, as an offset from the trigger it hangs off. */
interface Placed {
  left: number;
  top: number;
}

/**
 * The app's explanation bubble: a styled card that appears on hover and on
 * keyboard focus, replacing the browser's native `title` tooltip. One skin for
 * every place that explains something in passing (metric definitions, glossary
 * terms, table headers), so they all read the same.
 *
 * The card places itself. It used to take the side it opened toward from the call
 * site, which meant every new hint near an edge was one more chance to open off
 * the screen, and one did: the `i` on "Repli maximal" sits near the right edge of
 * the Évolution page and its card ran 44 pixels past the window. So the caller no
 * longer decides: on opening, the card measures its trigger against the viewport
 * and clamps itself inside it, above the trigger when there is room and below it
 * when there is not. `align` survives as a preference (which side of the trigger
 * to hang off, all else being equal); it is no longer what correctness rests on.
 *
 * It is rendered only while open rather than hidden with `display: none`, for the
 * reason the old comment gave for preferring `display` over `visibility`: an
 * absolutely positioned card still takes part in the page's scrollable area, and a
 * 288px bubble near the right edge would widen the whole page on a phone. Not
 * being there at all is the stronger version of the same guarantee, and the clamp
 * keeps the card inside the viewport while it is there.
 *
 * The trigger must stay focusable for the card to be reachable without a mouse;
 * `InfoDot` and `HintText` below do that for the two common shapes, and the card
 * opens on focus as well as on hover.
 */
function HoverCard({
  title,
  body,
  align = 'left',
  className,
  children,
}: {
  /** Optional heading, e.g. the term being defined. */
  title?: string;
  body: ReactNode;
  /** Which side of the trigger the card prefers to hang off, when the viewport
   * leaves the choice open. Never the difference between readable and off-screen. */
  align?: 'left' | 'center' | 'right';
  className?: string;
  children: ReactNode;
}) {
  const wrapRef = useRef<HTMLSpanElement>(null);
  const cardRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [placed, setPlaced] = useState<Placed | null>(null);

  const place = useCallback(() => {
    const wrap = wrapRef.current;
    const card = cardRef.current;
    if (!wrap || !card) return;
    const w = wrap.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    // `clientWidth` on the root, not `innerWidth`: the classic scrollbar on a
    // desktop browser is not room the card can use.
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;

    // The room the card actually has: the viewport less its margins, narrowed by
    // every ancestor that clips. The viewport is not the only thing that can hide
    // the card. Two of the hints on Performance sit in a table header inside a
    // card that carries `overflow-hidden` for its rounded corners, wrapped in an
    // `overflow-x-auto` scroller for the wide table: a card opening upward there
    // was cut off entirely, on screen and still invisible.
    let left0 = EDGE;
    let right0 = vw - EDGE;
    let top0 = 0;
    let bottom0 = vh;
    for (let el = wrap.parentElement; el && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const r = el.getBoundingClientRect();
      left0 = Math.max(left0, r.left);
      right0 = Math.min(right0, r.right);
      top0 = Math.max(top0, r.top);
      bottom0 = Math.min(bottom0, r.bottom);
    }

    const wanted =
      align === 'center'
        ? w.left + w.width / 2 - c.width / 2
        : align === 'right'
          ? w.right - c.width
          : w.left;
    // `Math.max` on the ceiling too: in a box narrower than the card the ceiling
    // would fall below the floor and the clamp would pin the card to the right
    // edge instead of the left.
    const left = Math.min(Math.max(wanted, left0), Math.max(left0, right0 - c.width));

    // Above by preference, because a card that covers what sits below the trigger
    // hides the rest of the sentence it explains. Below when above does not fit.
    const above = w.top - GAP - top0 >= c.height || w.top - top0 >= bottom0 - w.bottom;
    const top = above ? w.top - GAP - c.height : w.bottom + GAP;

    setPlaced({ left: left - w.left, top: top - w.top });
  }, [align]);

  // Before paint, so the card is never seen at the unplaced position it is first
  // rendered at (it is measured there, then moved).
  useLayoutEffect(() => {
    if (!open) {
      setPlaced(null);
      return;
    }
    place();
  }, [open, place]);

  // A card held open by the keyboard outlives a scroll or a rotation, and the
  // trigger moves under it. `capture` so inner scrollers count, not just the page.
  useEffect(() => {
    if (!open) return;
    const onMove = () => place();
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open, place]);

  return (
    <span
      ref={wrapRef}
      className={clsx('relative inline-flex', className)}
      onPointerEnter={() => setOpen(true)}
      onPointerLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      {open && (
        <span
          ref={cardRef}
          role="tooltip"
          style={
            placed
              ? { left: placed.left, top: placed.top }
              : // First pass: in the DOM to be measured, and not yet on screen.
                { left: 0, top: 0, visibility: 'hidden' }
          }
          className="pointer-events-none absolute z-40 flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-1 rounded-card border border-line bg-surface p-3 text-left normal-case shadow-[var(--shadow-card)]"
        >
          {title ? (
            <span className="font-display text-sm tracking-tight text-ink">{title}</span>
          ) : null}
          <span className="text-xs leading-relaxed font-normal tracking-normal text-ink-soft">
            {body}
          </span>
        </span>
      )}
    </span>
  );
}

/** The small "i" badge next to a label, explaining the number it sits on. */
export function InfoDot({
  text,
  title,
  align = 'left',
}: {
  text: string;
  title?: string;
  align?: 'left' | 'center' | 'right';
}) {
  return (
    <HoverCard title={title} body={text} align={align}>
      <span
        tabIndex={0}
        aria-label={text}
        className="grid h-3.5 w-3.5 cursor-help place-items-center rounded-full border border-line-strong text-[9px] font-semibold normal-case text-ink-faint outline-none focus-visible:border-brand focus-visible:text-brand"
      >
        i
      </span>
    </HoverCard>
  );
}

/** A word or phrase in running text that carries its own explanation. */
export function HintText({
  children,
  text,
  title,
  align = 'left',
}: {
  children: ReactNode;
  text: ReactNode;
  title?: string;
  align?: 'left' | 'center' | 'right';
}) {
  return (
    <HoverCard title={title} body={text} align={align}>
      <span
        tabIndex={0}
        className="cursor-help underline decoration-dotted decoration-brand/70 underline-offset-[3px] outline-none focus-visible:bg-brand/10"
      >
        {children}
      </span>
    </HoverCard>
  );
}
