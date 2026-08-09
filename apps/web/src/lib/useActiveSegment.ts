import { useState } from 'react';

/**
 * How far everything that is not the pointed-at segment steps back.
 *
 * One number, in one place, because that is the whole point of this file: two rings
 * whose dimming drifts apart look like a bug in one of them.
 */
const DIMMED = 0.3;

/**
 * The link between a ring and its legend: whichever side the pointer is on, both
 * light up and everything else steps back.
 *
 * Two cards draw a ring beside a legend of the same shares (the allocation on
 * Synthèse and the spending breakdown under it), and the behaviour a reader
 * recognises is not "the legend highlights" but "the two are the same thing". That
 * only holds while both cards agree on what is hovered, how far the rest dims, and
 * that the link runs both ways, so those three facts live here rather than once per
 * card.
 *
 * What is deliberately *not* here is the legend row itself. The two legends are a
 * narrow column of compact amounts and a two-column list of full ones, with
 * different gaps, paddings and figure widths; a component covering both would take
 * about as many props as it saves lines, and would be the thing that diverges
 * instead. The state and its rule are the part that must not diverge.
 *
 * The dimming carries no information of its own: every name, colour, share and
 * amount is already on screen at rest, and stays there. It is emphasis for a
 * pointer, so a reader without one loses nothing, and the legend rows stay
 * non-interactive rather than becoming a dozen tab stops that only change an
 * opacity.
 */
export function useActiveSegment(): {
  /** Key of the segment under the pointer, or null when it is elsewhere. */
  active: string | null;
  /** Opacity for one segment: full while nothing is pointed at, or while it is. */
  dim: (key: string) => number;
  /** Handlers for one segment, spread on both its shape and its legend row. */
  highlight: (key: string) => { onMouseEnter: () => void; onMouseLeave: () => void };
} {
  const [active, setActive] = useState<string | null>(null);

  return {
    active,
    dim: (key) => (active !== null && active !== key ? DIMMED : 1),
    highlight: (key) => ({
      onMouseEnter: () => setActive(key),
      onMouseLeave: () => setActive(null),
    }),
  };
}
