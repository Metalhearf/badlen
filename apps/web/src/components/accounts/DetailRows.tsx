import type { ReactNode } from 'react';

/**
 * The band the top row of two blocks lays itself out on: about three quarters, then the
 * rest.
 *
 * A container query and not a breakpoint: what decides whether two blocks fit side by side
 * is the width of the panel, and the app's sidebar comes out of the viewport, so two
 * viewport widths a breakpoint apart can leave the panel within a few pixels of each
 * other. 45rem is what the top row's two blocks need together, the ring having a width it
 * cannot go under and stay a circle. `minmax(17rem, 1fr)` because a quarter of the panel
 * is under the ring's own width at every ordinary window.
 *
 * No `items-start`: the two blocks share the row's height and finish on the same line.
 * Neither can be told a height in pixels, since the number of legend rows depends on the
 * perimeter.
 */
const DETAIL_BAND = 'grid gap-6 @[45rem]:grid-cols-[minmax(0,3fr)_minmax(17rem,1fr)]';

/**
 * The first tab of a category and of an account: performance and the ring on one band,
 * then what the perimeter holds, then what it costs and what it is made of. See
 * `CategoryTabKey` for why these are rows, not tabs.
 *
 * Every row disappears when it has nothing to show and the rows under it move up, which
 * is `categoryRows` and `accountRows` in lib/wealthScreen.ts. The band is a plain block
 * rather than a one-column grid when it holds one child, so a lone Performance card is
 * full width instead of three quarters of it with a hole beside it.
 *
 * Below the band's 45rem every row is one column in source order. 390 px of window leaves
 * 358 px of panel, and 768 px, where the app's sidebar appears, leaves 648 px.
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
       shape at the same width. `Distribution`'s own card declares `@container` too; a
       container query resolves against the nearest container ancestor, so the ring's
       legend still asks about the ring's column. */
    <div className="@container flex flex-col gap-6">
      {distribution ? (
        <div className={DETAIL_BAND}>
          {performance}
          {distribution}
        </div>
      ) : (
        performance
      )}

      {/* Under the band's width the accounts come first: the ring and the curve above them
          pushed the list a screen and a half down on a phone. */}
      <div className="@max-[45rem]:order-first">{contents}</div>

      {analysis}
    </div>
  );
}
