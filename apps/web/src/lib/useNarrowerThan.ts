import { useLayoutEffect, useState } from 'react';

/**
 * Does the box this ref is attached to have less room than `minWidth` pixels?
 *
 * The viewport is the wrong thing to ask: the sidebar appears at `md`, so a `md:`
 * breakpoint asks for the wide layout at the exact moment the content loses a third of its
 * width. What a table needs to know is how wide *it* is.
 *
 * Answered in JavaScript rather than by a container query, because a container query can
 * only hide one of two layouts and both would still be in the document, two hundred rows
 * built twice, every phone row a second copy of a name a search lands on. This returns a
 * boolean, and the caller renders one layout.
 *
 * Two rules make the answer safe to render from:
 *
 *  - measured in `useLayoutEffect`, before the first paint, so no frame of the wide layout
 *    is ever shown;
 *  - a width of zero is not an answer. That is what a box has where nothing lays anything
 *    out, and reading it as "narrower than everything" would hide a real table behind a
 *    `display: none`.
 *
 * Put the ref on a box whose width does not depend on what is inside it, or the
 * measurement feeds itself.
 */
export function useNarrowerThan(minWidth: number): {
  ref: (el: HTMLElement | null) => void;
  narrow: boolean;
} {
  const { ref, width } = useBoxWidth();
  return { ref, narrow: width > 0 && width < minWidth };
}

/**
 * The same measurement, as the number itself, for a caller comparing it against more than
 * one threshold: the pocket band asks of each of its segments whether the share of this
 * width it was given holds a line of text, which is three thresholds off one box.
 */
export function useBoxWidth(): { ref: (el: HTMLElement | null) => void; width: number } {
  // State rather than a ref for the element itself: the effect below has to run
  // again when the node arrives, and a ref assignment does not re-run anything.
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => setWidth(el.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);

  return { ref: setEl, width };
}
