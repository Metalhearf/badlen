import { useState } from 'react';

/** How far everything that is not the pointed-at segment steps back, in one place. */
const DIMMED = 0.3;

/**
 * The link between a drawing and its legend: whichever side the pointer is on, both light
 * up and everything else steps back. Not the legend row itself, laid out differently per
 * card, and `dim` is optional on the drawing. The dimming carries no information, so a
 * reader with no pointer loses nothing; focus lights a segment too (`WealthRing`).
 */
export function useActiveSegment(): {
  /** Key of the segment under the pointer, or null when it is elsewhere. */
  active: string | null;
  /** Opacity for one segment: full while nothing is pointed at, or while it is. */
  dim: (key: string) => number;
  /** Handlers for one segment, spread on both its shape and its legend row. */
  highlight: (key: string) => {
    onMouseEnter: () => void;
    onMouseLeave: () => void;
    onFocus: () => void;
    onBlur: () => void;
    /** What `tools/touch.mjs` finds a legend row by: a hover is a target it cannot see. */
    'data-segment': string;
  };
} {
  const [active, setActive] = useState<string | null>(null);

  return {
    active,
    dim: (key) => (active !== null && active !== key ? DIMMED : 1),
    highlight: (key) => ({
      onMouseEnter: () => setActive(key),
      onMouseLeave: () => setActive(null),
      onFocus: () => setActive(key),
      onBlur: () => setActive(null),
      'data-segment': key,
    }),
  };
}
