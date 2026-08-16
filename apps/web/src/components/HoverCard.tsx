import { clsx } from 'clsx';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { IconInfo } from './icons';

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
    // The same margin vertically, now that the clamp below can land a card on this
    // edge: the risk-profile card is taller than the room above its tile and came to
    // rest flush against the top of the window, which reads as clipped rather than as
    // placed. Nothing lost while no card was tall enough to reach it.
    let top0 = EDGE;
    let bottom0 = vh - EDGE;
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
    // Then clamped into the box, the way `left` already is. Choosing a side only
    // settles which end of the trigger the card starts from, and a tall card starting
    // below a trigger low on the page runs off the bottom exactly as the "Repli
    // maximal" card once ran off the right. The risk-profile explanation, which lists
    // seven weights and four bands, is the first card tall enough for that to show.
    // `Math.max` on the ceiling for the same reason as above: a card taller than its
    // box would otherwise be pinned to the bottom rather than to the top, hiding its
    // first line instead of its last.
    const wanted0 = above ? w.top - GAP - c.height : w.bottom + GAP;
    const top = Math.min(Math.max(wanted0, top0), Math.max(top0, bottom0 - c.height));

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
          {/* `whitespace-pre-line` so a card explaining several things at once can
              separate them with a blank line instead of running them into one block.
              The risk / tax explanations both list bands or rates, and a wall of prose
              at this width is a thing the reader gives up on rather than reads. It
              cannot affect the short hints: JSX folds the newlines of its own source
              into spaces, so only a `\n` written inside a string reaches the DOM. */}
          <span className="text-xs leading-relaxed font-normal tracking-normal whitespace-pre-line text-ink-soft">
            {body}
          </span>
        </span>
      )}
    </span>
  );
}

/**
 * The small information mark next to a label, explaining the number it sits on.
 *
 * It used to be a 14 by 14 circle drawn with a border, holding the letter `i` at
 * 9 pixels: a text glyph in a box, which is why it never sat right beside the real
 * icons around it. It is the line set's own information mark now. The trigger keeps
 * its `tabIndex` and its `aria-label`, which are what make the card reachable
 * without a mouse and what gives the mark a name; the icon itself is decoration on
 * top of that name, so it is hidden from the accessibility tree.
 *
 * `role="img"` is what lets the name survive the change. A bare `span` maps to the
 * generic role, which is not allowed to carry a name: while the letter was there
 * the name came from the text and the `aria-label` merely replaced it, but with the
 * text gone the label was the only name and axe rightly called it prohibited on 15
 * nodes across five pages. The mark is a graphic that means something, so it says so.
 */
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
        role="img"
        aria-label={text}
        /* The mark is 14px of drawing and it sits inside a line of text, so it cannot be
           grown to 44 without pushing that line apart. What a finger needs is 44 square of
           *tap*, which is not the same thing: an empty `::after` stretched 15px past every
           edge is exactly that, drawn nowhere and hit-tested everywhere. Only under
           `pointer-coarse:`, so a mouse keeps aiming at what it can see. The sweep measures
           the hit area rather than the box, so this reads as 46 x 46 there, and its
           companion section says whether the square took a tap owed to a neighbour.
           16px and not 15: 15 lands the edge of the square exactly on the floor, and a
           measurement that has to be exact to pass is one that fails on a fractional box. */
        className="relative inline-grid cursor-help place-items-center rounded-full text-ink-faint outline-none focus-visible:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:after:absolute pointer-coarse:after:-inset-[16px]"
      >
        {/* 14 pixels, the size the drawn circle occupied, so nothing around it
            shifts. Passed as `size` rather than as width/height: `absoluteStrokeWidth`
            (see icons.tsx) works out the stroke from `size`, so overriding only the
            box would have left the stroke computed for the 18px default and drawn it
            at 1.24 pixels instead of 1.6. At this size that difference is the whole
            question of whether the mark reads. */}
        <IconInfo size={14} aria-hidden />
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
        /* The target is the phrase, so it is as tall as the line the phrase is set in, and
           a 44px floor on it would space the sentence around it apart. That is the inline
           exception, which WCAG 2.5.5 and 2.5.8 both write down by name. The claim is on
           the element because `tools/touch.mjs` cannot always see the sentence: where the
           phrase is the whole of its block, its own inline test finds no other text and
           reports the mark as a small target. */
        data-touch-exempt="inline: a phrase inside running text, as tall as the line it is set in (WCAG 2.5.5 inline exception)"
        /* Focused, it draws the ring its sibling trigger above draws, and not the wash of
           `--brand` it used to: the phrase is set in the page's own faint ink, that ink is
           at its floor against the grounds it is written on, and ten percent of anything
           behind it took the margin away -- 3.79:1 on ten of the twenty-four palettes, in
           the focus state only, which is why five sweeps at rest never saw it. */
        className="cursor-help underline decoration-dotted decoration-brand/70 underline-offset-[3px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {children}
      </span>
    </HoverCard>
  );
}
