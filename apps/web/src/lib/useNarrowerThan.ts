import { useLayoutEffect, useState } from 'react';

/**
 * Does the box this ref is attached to have less room than `minWidth` pixels?
 *
 * The viewport is the wrong thing to ask, and asking it is how a table ends up
 * cut in two at the width where it looked safest. The sidebar appears at `md`, so
 * a 768px viewport gives the content 472px while a 767px one gives it 751px: a
 * `md:` breakpoint asks for the wide layout at the exact moment the content loses
 * a third of its width. What a table needs to know is how wide *it* is, and that
 * is a property of its own box.
 *
 * The same question is answered in CSS elsewhere in this app (`@container` and the
 * `@[26rem]:` variants on the stat tiles). It is answered in JavaScript here for
 * one reason: a container query can only hide one of two layouts, so both would be
 * rendered and both would sit in the document. On a list of two hundred operations
 * that is two hundred rows built twice, and every one of the phone rows would be
 * a second copy of a name a search lands on. This returns a boolean instead, and
 * the caller renders one layout.
 *
 * Two rules make the answer safe to render from:
 *
 *  - It is measured in `useLayoutEffect`, before the first paint, so the reader
 *    never sees one frame of the wide layout before it is replaced.
 *  - A width of zero is not an answer. That is what a box has where nothing lays
 *    anything out (jsdom) or where it is not displayed at all, and reading it as
 *    "narrower than everything" would turn every test into the phone layout and
 *    hide a real table behind a `display: none`. Until something measures wider
 *    than nothing, the answer is false and the caller draws its table.
 *
 * Put the ref on a box whose width does not depend on what is inside it, or the
 * measurement feeds itself: the cards this is used for are `overflow-hidden`, which
 * is exactly what stops a flex item being pushed wider by its own content.
 */
export function useNarrowerThan(minWidth: number): {
  ref: (el: HTMLElement | null) => void;
  narrow: boolean;
} {
  // State rather than a ref for the element itself: the effect below has to run
  // again when the node arrives, and a ref assignment does not re-run anything.
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [narrow, setNarrow] = useState(false);

  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => {
      const width = el.getBoundingClientRect().width;
      setNarrow(width > 0 && width < minWidth);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, minWidth]);

  return { ref: setEl, narrow };
}
