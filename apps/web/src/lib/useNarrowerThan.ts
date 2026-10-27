import { useLayoutEffect, useState } from 'react';

/**
 * Does the box this ref is attached to have less room than `minWidth` pixels? Not the
 * viewport: the sidebar appears at `md`, just as the content loses a third of its width.
 * Not a container query, which can only hide one of two layouts both built in the DOM.
 *
 * Measured in `useLayoutEffect`, before the first paint. A width of zero is no answer: it
 * is what an unlaid box has, so the window answers until then, since no box is wider than
 * it (a phone would otherwise draw the wide layout once, for nothing). Put the ref on a box
 * whose width does not depend on its content, or the measurement feeds itself.
 */
export function useNarrowerThan(minWidth: number): {
  ref: (el: HTMLElement | null) => void;
  narrow: boolean;
} {
  // State, not a ref: the effect must run again when the node arrives.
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

  return { ref: setEl, narrow: (width || window.innerWidth) < minWidth };
}
