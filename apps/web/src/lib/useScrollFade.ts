import { useLayoutEffect, useState } from 'react';

/** Which edges of a scroller still have content behind them. */
export type ScrollFade = 'none' | 'top' | 'bottom' | 'both';

/**
 * Which edges of the box this ref is attached to are hiding something.
 *
 * A scroller says "there is more" with its scrollbar, and a scroller that hides its
 * scrollbar says nothing at all. The sidebar's list of places is one of those
 * (`.scrollbar-none`, so a 72px rail is not half gutter), and under 910px of window
 * its last entry is below the fold while the list still ends on a section divider:
 * it reads as a finished list rather than a cut one. This is what tells the edge to
 * fade instead (`[data-scroll-fade]` in index.css).
 *
 * Three things move the answer and all three are watched, because missing any one of
 * them leaves a fade painted over a list that is already fully read:
 *
 *  - the reader scrolls, which is the `scroll` listener;
 *  - the box changes size, which is the window getting shorter and is the whole
 *    reason this exists;
 *  - what is inside it changes height without the box moving, which is a section of
 *    the sidebar being folded. That one is why the children are observed too: a
 *    `ResizeObserver` on the scroller reports its border box and never its
 *    `scrollHeight`, so folding a section would have gone unnoticed.
 *
 * Measured in `useLayoutEffect` and not `useEffect`, for the reason
 * `useNarrowerThan` gives: before the first paint, so no frame is drawn with the
 * wrong edge faded.
 */
export function useScrollFade(): {
  ref: (el: HTMLElement | null) => void;
  fade: ScrollFade;
} {
  // State rather than a ref for the element itself: the effect below has to run
  // again when the node arrives, and a ref assignment does not re-run anything.
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [fade, setFade] = useState<ScrollFade>('none');

  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => {
      // A scroller at its end rarely lands on a round number: a fractional row height
      // leaves a pixel of scroll behind, and reading that pixel as "there is more"
      // would fade the last entry for ever, which is the defect this repairs.
      const slack = 1;
      const above = el.scrollTop > slack;
      const below = el.scrollTop + el.clientHeight < el.scrollHeight - slack;
      setFade(above && below ? 'both' : above ? 'top' : below ? 'bottom' : 'none');
    };
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    if (typeof ResizeObserver === 'undefined') {
      return () => el.removeEventListener('scroll', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    for (const child of Array.from(el.children)) observer.observe(child);
    return () => {
      el.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, [el]);

  return { ref: setEl, fade };
}
