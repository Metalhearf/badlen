import { useState } from 'react';

/**
 * How far everything that is not the pointed-at segment steps back. One number in one
 * place: two legends whose dimming drifts apart look like a bug in one of them.
 */
const DIMMED = 0.3;

/**
 * The link between a drawing and its legend: whichever side the pointer is on, both light
 * up and everything else steps back.
 *
 * What a reader recognises is not "the legend highlights" but "the two are the same
 * thing", which only holds while the cards agree on what is hovered, how far the other
 * rows of the legend step back, and that the link runs both ways. The legend row itself is
 * deliberately not here: the legends are laid out differently, and a component covering
 * them all would be the thing that diverges instead. Neither is the shape on the drawing,
 * which `dim` offers and a caller may decline: an arc of a ring and a stacked ribbon under
 * a stroke do not go quiet at the same opacity.
 *
 * The dimming carries no information of its own, every name, colour, share and amount is
 * on screen at rest and stays there, so a reader with no pointer loses nothing. Focus
 * lights a segment too, for the one legend that asks to be a tab stop (`WealthRing`).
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
