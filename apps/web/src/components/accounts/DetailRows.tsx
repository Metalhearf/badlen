import type { ReactNode } from 'react';

/**
 * The band the top row of two blocks lays itself out on: about three quarters, then the
 * rest.
 *
 * A container query and not a breakpoint, because what decides whether two blocks fit side
 * by side is the width of the panel and the panel is not the viewport: the app's sidebar
 * comes out of it, so two viewport widths a breakpoint apart can leave the panel within a
 * few pixels of each other. 45rem is what the top row's two blocks need together, the ring
 * having a width it cannot go under and stay a circle.
 *
 * `minmax(17rem, 1fr)` rather than a bare `1fr` because a quarter of the panel is under
 * the ring's own width at every ordinary window: past the floor the narrow column stops
 * and the wide one takes what is left. The alternative was a ring drawn smaller, which is
 * redrawing the ring. The legend's names cost this row nothing, `DistributionTab` giving
 * each name a line of its own rather than widening this floor.
 *
 * No `items-start`: the two blocks share the row's height and finish on the same line,
 * which is the whole reason this is a grid. The curve grows into that height and the ring
 * centres itself in it; neither can be told a height in pixels, since the number of legend
 * rows depends on the perimeter.
 */
const DETAIL_BAND = 'grid gap-6 @[45rem]:grid-cols-[minmax(0,3fr)_minmax(17rem,1fr)]';

/**
 * The first tab of a category and of an account: three rows, top to bottom.
 *
 * Performance and the ring on one band, then what the perimeter holds, then what it
 * costs and what it is made of. See `CategoryTabKey` for why these are rows, not tabs.
 *
 * The order is the reader's order of interest and it is deliberate: the band answers
 * "how is this doing and what is it made of" in one glance, the list under it is what
 * they came to read row by row, and the analysis is last because an ongoing charge and
 * a sector split are the two figures on this screen that move least often.
 *
 * **Every row disappears when it has nothing to show, and the rows under it move up.**
 * That is `categoryRows` and `accountRows` in categories.ts, one level up from here: a
 * block over nothing promises an answer and hands back an apology. A compte courant comes
 * out as one curve over its own facts, which is the whole of what it has to say. The band is a plain block rather than a
 * one-column grid when it holds one child, so a lone Performance card is full width
 * instead of three quarters of it with a hole beside it.
 *
 * **At 390 px** every row is one column and the order is the source order: Performance,
 * then the ring, then the list, then the fees, then the sectors, then geography. Both
 * bands' splits are off well before that -- 390 px of window leaves 358 px of panel, and
 * 768 px, where the app's sidebar appears, leaves 648 px.
 */
export function DetailRows({
  performance,
  distribution,
  contents,
  analysis,
}: {
  /** Always drawn: every perimeter has a value and a history of it. */
  performance: ReactNode;
  /** The ring, when this whole has parts to divide. */
  distribution: ReactNode | null;
  /** What this perimeter holds, which is what the tab is named for. */
  contents: ReactNode;
  /** The ongoing charge and the two exposures, when securities are held. */
  analysis: ReactNode | null;
}) {
  return (
    /* The container both bands query, declared once around all three rows so they change
       shape at the same width. `DistributionTab`'s own card declares `@container` too, and
       that is not a conflict: a container query resolves against the nearest container
       ancestor, so the ring's legend still asks about the ring's column. */
    <div className="@container flex flex-col gap-6">
      {distribution ? (
        <div className={DETAIL_BAND}>
          {performance}
          {distribution}
        </div>
      ) : (
        performance
      )}

      {contents}

      {analysis}
    </div>
  );
}
