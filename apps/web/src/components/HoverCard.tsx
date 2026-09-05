import { clsx } from 'clsx';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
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
 * The card places itself, and the caller does not decide the side: on opening, the
 * card measures its trigger against the viewport and clamps itself inside it, above
 * the trigger when there is room and below it when there is not. A hint near an edge
 * would otherwise open off the screen, which a call site cannot know about. `align`
 * is a preference only (which side of the trigger to hang off, all else being
 * equal), and it is not what correctness rests on.
 *
 * It is rendered only while open rather than hidden with `display: none`, which is
 * also why `display` is preferred over `visibility`: an absolutely positioned card
 * still takes part in the page's scrollable area, and a
 * 288px bubble near the right edge would widen the whole page on a phone. Not
 * being there at all is the stronger version of the same guarantee, and the clamp
 * keeps the card inside the viewport while it is there.
 *
 * The trigger must stay focusable for the card to be reachable without a mouse;
 * `InfoDot`, `HintText` and `RailTip` below do that for the three common shapes,
 * and the card opens on focus as well as on hover.
 */
export function HoverCard({
  title,
  body,
  align = 'left',
  placement = 'block',
  detached = false,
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
   * and below are its own neighbours -- the folded sidebar, where the card would
   * otherwise cover the entries the reader is comparing it against).
   */
  placement?: 'block' | 'inline-end';
  /**
   * Hang the card off `<body>` instead of off the trigger.
   *
   * An absolutely positioned card is still a descendant of everything the trigger is
   * inside, so one ancestor with `overflow` other than `visible` cuts it off, however
   * well it is placed. The sidebar's list of places is exactly that: it scrolls
   * (`overflow-y-auto`, which CSS computes to `auto` on the other axis too), so a card
   * opening out of a 72px rail was clipped at the rail's edge. Detached it is nobody's
   * descendant, is positioned against the viewport, and the clip walk below has nothing
   * left to look for.
   */
  detached?: boolean;
  className?: string;
  /** The card's own width, so a one-word label is not dressed in a 288px bubble. */
  cardClassName?: string;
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
    // The innermost box the trigger scrolls inside, as a border box and so with its
    // scrollbar counted in. `inline-end` opens off that edge rather than off the
    // trigger's own: a scrollbar narrows the content box the trigger is laid out in,
    // so a card measured from the trigger alone slides back by exactly the scrollbar's
    // width and covers it -- covers, that is, the one other thing on screen saying the
    // list continues. Read for every card, since a detached one is the case that needs
    // it: nothing clips a detached card, which is why the clamps below skip it, but
    // where its trigger ends is still a fact about the trigger.
    let scroller = Number.NEGATIVE_INFINITY;
    for (let el = wrap.parentElement; el && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const r = el.getBoundingClientRect();
      if (scroller === Number.NEGATIVE_INFINITY) scroller = r.right;
      if (detached) continue;
      left0 = Math.max(left0, r.left);
      right0 = Math.min(right0, r.right);
      top0 = Math.max(top0, r.top);
      bottom0 = Math.min(bottom0, r.bottom);
    }

    if (placement === 'inline-end') {
      // Beside the trigger, and the side is worked out the way the block placement
      // works out above-or-below: the end side by preference, the start side when the
      // card does not fit there. A rail can be on either edge of a window, and a
      // reader who has narrowed theirs to half a screen still has one.
      const beside = Math.max(w.right, scroller) + GAP;
      const wanted = beside + c.width <= right0 ? beside : w.left - GAP - c.width;
      const left = Math.min(Math.max(wanted, left0), Math.max(left0, right0 - c.width));
      // Centred on the entry it names rather than aligned to its top: the card is
      // shorter than the row at the top of the rail and taller than it at the bottom,
      // and centring is the only rule that reads as "this one" at both ends. Then
      // clamped, so the last entry of a list does not open a card off the bottom.
      const centred = w.top + w.height / 2 - c.height / 2;
      const top = Math.min(Math.max(centred, top0), Math.max(top0, bottom0 - c.height));
      setPlaced(detached ? { left, top } : { left: left - w.left, top: top - w.top });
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

    setPlaced(detached ? { left, top } : { left: left - w.left, top: top - w.top });
  }, [align, placement, detached]);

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
      ref={cardRef}
      role="tooltip"
      style={
        placed
          ? { left: placed.left, top: placed.top }
          : // First pass: in the DOM to be measured, and not yet on screen.
            { left: 0, top: 0, visibility: 'hidden' }
      }
      className={clsx(
        'pointer-events-none z-40 flex max-w-[calc(100vw-2rem)] flex-col gap-1 rounded-card border border-line bg-surface p-3 text-left normal-case shadow-[var(--shadow-card)]',
        // Against the viewport once it is out of the trigger's subtree, since there is
        // no positioned ancestor left to be absolute inside of.
        detached ? 'fixed' : 'absolute',
        cardClassName,
      )}
    >
      {title ? <span className="font-display text-sm tracking-tight text-ink">{title}</span> : null}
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
  ) : null;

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
      {card && detached ? createPortal(card, document.body) : card}
    </span>
  );
}

/**
 * The small information mark next to a label, explaining the number it sits on.
 *
 * It is the line set's own information mark, and not the letter `i` drawn at 9 pixels
 * inside a bordered circle: a text glyph in a box never sits right beside the real
 * icons around it. The trigger carries a `tabIndex` and an `aria-label`, which are
 * what make the card reachable without a mouse and what gives the mark a name; the icon itself is decoration on
 * top of that name, so it is hidden from the accessibility tree.
 *
 * `role="img"` is what lets that name exist at all. A bare `span` maps to the generic
 * role, which is not allowed to carry a name, and with no text inside the trigger the
 * `aria-label` is the only name there is: axe calls that prohibited, on every one of
 * these marks. The mark is a graphic that means something, so it says so.
 *
 * **Unless the page already says it.** A caller that draws the same sentence in plain
 * text beside the mark hands it `repeatsVisibleText`, and the mark then carries neither a
 * name nor a tab stop: a screen reader on the Performance card of a passbook read the
 * whole paragraph twice, once off this `aria-label` and once off the paragraph under the
 * chart. Both halves have to go together. Keeping the tab stop and dropping the name
 * would leave a focusable thing that announces nothing, and keeping the name and dropping
 * the stop would leave the sentence in the tree twice, which is the defect. The mark stays
 * on screen, where it is a mouse reader's way to the same words without scrolling.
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
        /* Focused, it draws the ring its sibling trigger above draws, and never a wash of
           `--brand`: the phrase is set in the page's own faint ink, that ink is at its
           floor against the grounds it is written on, and ten percent of anything behind
           it takes the margin away -- 3.79:1 on ten of the twenty-four palettes, in the
           focus state only, which is why a sweep at rest does not see it. */
        className="cursor-help underline decoration-dotted decoration-brand/70 underline-offset-[3px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {children}
      </span>
    </HoverCard>
  );
}

/**
 * The label of a control that has been reduced to its icon: every entry of the
 * folded sidebar, the progress chip above them and the account button below.
 *
 * The rail used to say those names through the browser's own `title` tooltip, which
 * is drawn by the operating system in the system font, at the system size, after the
 * system's own delay -- the one thing on screen the app has no say over. This is the
 * same card the information marks use, so a name in the rail is set the way every
 * other passing explanation in the app is.
 *
 * Detached and opening beside the trigger, for the two reasons the props above give:
 * the list of places scrolls, so a card inside it would be cut off at the rail's
 * edge, and a card above or below an entry would cover the entries either side of it.
 *
 * The name is NOT this card's to give. A card appears on hover and on focus and is
 * gone the rest of the time, so an icon whose only name was in it would be a link
 * with no name at all to a screen reader. Every caller therefore keeps a real
 * accessible name on the trigger itself, and this only draws it.
 */
export function RailTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <HoverCard
      body={label}
      placement="inline-end"
      detached
      // Shrink-to-fit rather than the 288px the explanations take: this card holds one
      // word, and a bubble eight times wider than its contents reads as a panel.
      cardClassName="w-auto"
      // The wrapper is what the entry now sits in, and an entry is as wide as the rail.
      className="w-full"
    >
      {children}
    </HoverCard>
  );
}
