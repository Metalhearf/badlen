import type { ReactNode } from 'react';

/**
 * The band a row of two blocks lays itself out on: about three quarters, then the rest.
 *
 * One exported class list and not two, because the first tab draws this shape twice --
 * Performance beside Distribution at the top, the fee scanner beside the sector split at
 * the bottom -- and the whole point of stacking them was that the three rows look like
 * three rows rather than three drawings. Written twice, the two would part company the
 * first time either was tuned.
 *
 * **Why the split is a container query and not a breakpoint.** What decides whether two
 * blocks fit side by side is the width of the panel, and the panel is not the viewport:
 * it sits inside the app's sidebar, which appears at 768 px, and beside this screen's own
 * rail, which becomes a 208 px column at `xl`. Measured in a browser on this worktree, a
 * 1280 px window leaves the panel 752 px and a 1024 px one leaves it 728 px -- twenty-four
 * pixels apart across a breakpoint that changes the page by 245 px. A viewport breakpoint
 * tuned on one of those is wrong on the other, and would be wrong again the day the rail
 * moves.
 *
 * **Why 45rem.** 720 px is what the two blocks need together: the ring is 208 px inside a
 * card whose padding is 20 px a side, so its column cannot go under 272 px and stay a
 * circle, and the curve beside it wants the rest. Below that the row is one column, which
 * is also what a phone gets.
 *
 * **Why `minmax(17rem, 1fr)` rather than a bare `1fr`.** A quarter of 752 px is 188 px,
 * which is under the ring's own width: three quarters is what a wide enough screen gives
 * (measured at 1920 px of window, 1026 px against 342 px), but under 1152 px of panel the
 * narrow column stops at its floor and the wide one takes what is left -- 456 px against
 * 272 px at 1280, 616 against 272 at 1440. The alternative was a ring drawn smaller in a
 * narrow column, which is redrawing the ring.
 *
 * **What that costs, measured.** The ring's legend spends its width on a dot, a share and
 * an amount before the name gets any, so at 272 px of column the name is left 53 px and
 * truncates: "Assurance-vie" reads "Assur…" at 1280, and in full at 1920 (123 px) and at
 * 390 px (152 px, the card being the whole panel there). It is the one thing on this screen that reads worse than
 * it did in a tab of its own, and it is worth the trade for a reason particular to this
 * layout: the row immediately under the ring lists every one of those same names in full,
 * a hundred pixels lower on the same screen. The `title` on each row and the ring's own
 * tooltip are the other two ways to the whole name.
 *
 * `items-start` so the shorter of the two keeps its own height instead of being stretched
 * into empty paper.
 */
export const DETAIL_BAND =
  'grid items-start gap-6 @[45rem]:grid-cols-[minmax(0,3fr)_minmax(17rem,1fr)]';

/**
 * The first tab of a category and of an account: three rows, top to bottom.
 *
 * Performance and the ring on one band, then what the perimeter holds, then what it
 * costs and what it is made of. Those were four of the five tabs this screen opened on
 * until 2026-08-19; the reader had to visit four addresses to assemble one answer, and
 * three of the four were a single block of content. See `CategoryTabKey` for the trade.
 *
 * The order is the reader's order of interest and it is deliberate: the band answers
 * "how is this doing and what is it made of" in one glance, the list under it is what
 * they came to read row by row, and the analysis is last because an ongoing charge and
 * a sector split are the two figures on this screen that move least often.
 *
 * **Every row disappears when it has nothing to show, and the rows under it move up.**
 * That is `categoryRows` and `accountRows` in categories.ts, one level up from here, and
 * it is the rule the tab bar used to apply to itself: a block over nothing promises an answer and hands
 * back an apology. A compte courant comes out as one curve over its own facts, which is
 * the whole of what a compte courant has to say. The band is a plain block rather than a
 * one-column grid when it holds one child, so a lone Performance card is full width
 * instead of three quarters of it with a hole beside it.
 *
 * **At 390 px** every row is one column and the order is the source order: Performance,
 * then the ring, then the list, then the fees, then the sectors. The band's own split is
 * off well before that -- 390 px of window leaves 358 px of panel, and 768 px, where the
 * app's sidebar appears, leaves 648 px.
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
  /** The ongoing charge and the sector split, when securities are held. */
  analysis: ReactNode | null;
}) {
  return (
    /* The container the two bands query, declared once around all three rows so both
       split at the same width. `DistributionTab`'s own card declares `@container` too
       and that is not a conflict: a container query resolves against the nearest
       container ancestor, so the ring's legend still asks about the ring's column. */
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
