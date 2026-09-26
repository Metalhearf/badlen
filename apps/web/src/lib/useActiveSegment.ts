import { useState } from 'react';

/**
 * How far everything that is not the pointed-at segment steps back. One number in one
 * place: two rings whose dimming drifts apart look like a bug in one of them.
 */
const DIMMED = 0.3;

/**
 * The link between a ring and its legend: whichever side the pointer is on, both light up
 * and everything else steps back.
 *
 * What a reader recognises is not "the legend highlights" but "the two are the same
 * thing", which only holds while both cards agree on what is hovered, how far the rest
 * dims, and that the link runs both ways. The legend row itself is deliberately not here:
 * the two legends are laid out differently, and a component covering both would be the
 * thing that diverges instead.
 *
 * The dimming carries no information of its own -- every name, colour, share and amount is
 * on screen at rest and stays there -- so a reader with no pointer loses nothing, and the
 * legend rows stay non-interactive rather than becoming tab stops that change an opacity.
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
