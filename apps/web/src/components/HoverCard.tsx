import { clsx } from 'clsx';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { IconInfo } from './icons';

/** Gap the card keeps from the edge of the viewport. Matches the `max-w` below, so a
 *  card wide enough to be capped lands exactly between the two margins. */
const EDGE = 16;
/** Gap between the trigger and the card. */
const GAP = 8;

/** Where the card ended up, in the window. */
interface Placed {
  left: number;
  top: number;
}

/**
 * The app's explanation bubble: a styled card that appears on hover and on keyboard focus,
 * replacing the browser's native `title` tooltip. One skin for every place that explains
 * something in passing, so they all read the same.
 *
 * The card places itself and the caller does not decide the side: it measures its trigger
 * against the viewport and clamps itself inside it, since a hint near an edge would
 * otherwise open off the screen and a call site cannot know about that. `align` is a
 * preference only, never what correctness rests on.
 *
 * A manual popover, in the top layer: no card paints over it and no scroller clips it, so
 * the window is the only box it has to fit in. Rendered only while open.
 *
 * The trigger must stay focusable for the card to be reachable without a mouse; `InfoDot`,
 * `HintText` and `RailTip` below do that for the three common shapes.
 */
export function HoverCard({
  title,
  body,
  align = 'left',
  placement = 'block',
  className,
  cardClassName = 'w-72',
  children,
}: {
  /** Optional heading, e.g. the term being defined. */
  title?: string;
  body: ReactNode;
  /** Which side of the trigger the card prefers to hang off, when the viewport
   * leaves the choice open. Never the difference between readable and off-screen. */
  align?: 'left' | 'center' | 'right';
  /**
   * Above or below the trigger (`block`, the default, for a mark sitting in a line of
   * text), or beside it (`inline-end`, for a trigger in a column so narrow that above
   * and below are its own neighbours, the folded sidebar, where the card would
   * otherwise cover the entries the reader is comparing it against).
   */
  placement?: 'block' | 'inline-end';
  className?: string;
  /** The card's own width, so a one-word label is not dressed in a 288px bubble. */
  cardClassName?: string;
  children: ReactNode;
}) {
  const wrapRef = useRef<HTMLSpanElement>(null);
  const cardRef = useRef<HTMLSpanElement | null>(null);
  const showCard = useCallback((el: HTMLSpanElement | null) => {
    cardRef.current = el;
    el?.showPopover();
  }, []);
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

    const left0 = EDGE;
    const right0 = vw - EDGE;
    // The same margin vertically, for the card taller than the room above its trigger:
    // flush against the top of the window reads as clipped rather than as placed.
    const top0 = EDGE;
    const bottom0 = vh - EDGE;
    // The innermost box the trigger scrolls inside, as a border box and so with its
    // scrollbar counted in. `inline-end` opens off that edge rather than off the trigger's
    // own, because a scrollbar narrows the content box the trigger is laid out in and a
    // card measured from the trigger alone would slide back over it.
    let scroller = Number.NEGATIVE_INFINITY;
    for (let el = wrap.parentElement; el && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      scroller = el.getBoundingClientRect().right;
      break;
    }

    if (placement === 'inline-end') {
      // Beside the trigger: the end side by preference, the start side when the card does
      // not fit there. A rail can be on either edge of a window.
      const beside = Math.max(w.right, scroller) + GAP;
      const wanted = beside + c.width <= right0 ? beside : w.left - GAP - c.width;
      const left = Math.min(Math.max(wanted, left0), Math.max(left0, right0 - c.width));
      // Centred on the entry it names rather than aligned to its top, which is the only
      // rule that reads as "this one" whether the card is shorter or taller than the row.
      // Then clamped, so the last entry of a list does not open a card off the bottom.
      const centred = w.top + w.height / 2 - c.height / 2;
      const top = Math.min(Math.max(centred, top0), Math.max(top0, bottom0 - c.height));
      setPlaced({ left, top });
      return;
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
    // Then clamped into the box, the way `left` already is: choosing a side only settles
    // which end of the trigger the card starts from, so a tall card low on the page still
    // runs off the bottom. `Math.max` on the ceiling for the same reason as above, a card
    // taller than its box would be pinned to the bottom, hiding its first line.
    const wanted0 = above ? w.top - GAP - c.height : w.bottom + GAP;
    const top = Math.min(Math.max(wanted0, top0), Math.max(top0, bottom0 - c.height));

    setPlaced({ left, top });
  }, [align, placement]);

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

  const card = open ? (
    <span
      ref={showCard}
      popover="manual"
      role="tooltip"
      style={
        placed
          ? { left: placed.left, top: placed.top }
          : // First pass: in the DOM to be measured, and not yet on screen.
            { left: 0, top: 0, visibility: 'hidden' }
      }
      className={clsx(
        'pointer-events-none fixed inset-auto m-0 flex max-w-[calc(100vw-2rem)] flex-col gap-1 rounded-card border border-line bg-surface p-3 text-left normal-case shadow-[var(--shadow-card)]',
        cardClassName,
      )}
    >
      {title ? <span className="font-display text-sm tracking-tight text-ink">{title}</span> : null}
      {/* `whitespace-pre-line` so a card explaining several things at once can separate
          them with a blank line rather than run them into one block at this width. It
          cannot affect the short hints: JSX folds the newlines of its own source into
          spaces, so only a `\n` written inside a string reaches the DOM. */}
      <span className="text-xs leading-relaxed font-normal tracking-normal whitespace-pre-line text-ink-soft">
        {body}
      </span>
    </span>
  ) : null;

  return (
    <span
      ref={wrapRef}
      className={clsx('relative inline-flex', className)}
      onPointerEnter={() => setOpen(true)}
      onPointerLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      // WCAG 1.4.13: a card that appears on focus must be dismissible without moving it.
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        // Only the card: a dialog around it keeps its own Escape for the next press.
        e.stopPropagation();
        setOpen(false);
      }}
    >
      {children}
      {card}
    </span>
  );
}

/**
 * The small information mark next to a label, explaining the number it sits on.
 *
 * The trigger carries the `tabIndex` and the `aria-label`; the icon is decoration on top
 * of that name and is hidden from the accessibility tree. `role="img"` is what lets the
 * name exist at all: a bare `span` maps to the generic role, which is not allowed to carry
 * one, and axe calls that prohibited.
 *
 * **Unless the page already says it.** A caller that draws the same sentence in plain text
 * beside the mark hands it `repeatsVisibleText`, and the mark then carries neither a name
 * nor a tab stop. Both halves go together: the tab stop alone is a focusable thing that
 * announces nothing, and the name alone leaves the sentence in the tree twice.
 */
export function InfoDot({
  text,
  title,
  align = 'left',
  repeatsVisibleText = false,
}: {
  text: string;
  title?: string;
  align?: 'left' | 'center' | 'right';
  /** True when the caller prints `text` in full beside the mark. See above. */
  repeatsVisibleText?: boolean;
}) {
  return (
    <HoverCard title={title} body={text} align={align}>
      <span
        {...(repeatsVisibleText
          ? { tabIndex: -1, 'aria-hidden': true }
          : { tabIndex: 0, role: 'img' as const, 'aria-label': text })}
        /* The mark sits inside a line of text, so it cannot be grown to 36px without
           pushing that line apart. What a finger needs is 36 square of *tap*, which an
           empty `::after` stretched past every edge gives: drawn nowhere, hit-tested
           everywhere. Only under `pointer-coarse:`, so a mouse keeps aiming at what it can
           see. The inset is 16px, which makes the square 46 rather than the floor's 36
           exactly: a square whose edge lands on the floor is a measurement that fails on
           a fractional box, and the overhang costs nothing a reader can see. */
        className="relative inline-grid cursor-help place-items-center rounded-full text-ink-faint outline-none focus-visible:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:after:absolute pointer-coarse:after:-inset-[16px]"
      >
        {/* Passed as `size` rather than as width/height: `absoluteStrokeWidth` (see
            icons.tsx) works out the stroke from `size`, so overriding only the box would
            leave the stroke computed for the 18px default and draw it too thin to read. */}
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
        /* The target is the phrase, so it is as tall as the line it is set in and a 36px
           floor would space the sentence apart: the WCAG 2.5.5 inline exception. The claim
           is on the element because `tools/touch.mjs` cannot always see the sentence --
           where the phrase is the whole of its block it finds no other text. */
        data-touch-exempt="inline: a phrase inside running text, as tall as the line it is set in (WCAG 2.5.5 inline exception)"
        /* Focused, it draws a ring and never a wash of `--brand`: the phrase is set in the
           page's faint ink, already at its floor against the grounds it is written on, so
           any tint behind it takes the margin away. A sweep at rest does not see that. */
        className="cursor-help underline decoration-dotted decoration-brand/70 underline-offset-[3px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {children}
      </span>
    </HoverCard>
  );
}

/**
 * The label of a control that has been reduced to its icon: every entry of the folded
 * sidebar and the progress chip above them.
 *
 * Opening beside the trigger, since a card above or below an entry would cover the
 * entries either side of it.
 *
 * The name is NOT this card's to give. A card appears on hover and on focus and is gone
 * the rest of the time, so an icon whose only name was in it would be a link with no name
 * at all to a screen reader. Every caller keeps a real accessible name on the trigger
 * itself, and this only draws it.
 */
export function RailTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <HoverCard
      body={label}
      placement="inline-end"
      // Shrink-to-fit rather than the width the explanations take: this card holds one
      // word, and a bubble far wider than its contents reads as a panel.
      cardClassName="w-auto"
      // The wrapper is what the entry now sits in, and an entry is as wide as the rail.
      className="w-full"
    >
      {children}
    </HoverCard>
  );
}
