import type { ReactNode } from 'react';

/* ---------------------------------------------------------------------------------
 * The one width the rows of this screen change shape at: `45rem`, of the panel.
 *
 * Written twice below because Tailwind reads class names out of the source text and
 * cannot follow a variable, so the number is in two literals and this paragraph is what
 * keeps them one decision. Moving it means moving both.
 *
 * **Why a container query and not a breakpoint.** What decides whether blocks fit side by
 * side is the width of the panel, and the panel is not the viewport: it sits inside the
 * app's sidebar, which appears at 768 px, and beside this screen's own rail, which becomes
 * a 208 px column at `xl`. Measured in a browser on this worktree, a 1280 px window leaves
 * the panel 752 px and a 1024 px one leaves it 728 px -- twenty-four pixels apart across a
 * breakpoint that changes the page by 245 px. A viewport breakpoint tuned on one of those
 * is wrong on the other, and would be wrong again the day the rail moves.
 *
 * **Why 45rem.** 720 px is what the top row's two blocks need together: the ring is 208 px
 * inside a card whose padding is 20 px a side, so its column cannot go under 272 px and
 * stay a circle, and the curve beside it wants the rest. It is also, measured, the width
 * at which the bottom row's three thirds stop being a joke: 720 px of panel gives each of
 * them 224 px, which is the narrowest of them (the sector bars) at its own comfortable
 * width and the widest (the fee scanner) still holding a legible chart. Below it every row
 * is one column, which is also what a phone gets.
 * --------------------------------------------------------------------------------- */

/**
 * The band the top row of two blocks lays itself out on: about three quarters, then the
 * rest.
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
 * truncates: "Assurance-vie" needs 89 px and reads "Assur…" between 1024 and 1600, and in
 * full at 1920 (123 px of room) and at 390 px (141 px, the card being the whole panel
 * there). It is the one thing on this screen that reads worse than it did in a tab of its
 * own, and it is worth the trade for a reason particular to this layout: the row
 * immediately under the ring lists every one of those same names in full, a hundred pixels
 * lower on the same screen. The `title` on each row and the ring's own tooltip are the
 * other two ways to the whole name.
 *
 * The two ways out both cost something this row was told to keep, which is why neither is
 * taken here. The legend row is 177 px of dot, share and amount whatever the column is, so
 * the name is the column's width less that: widening the floor to 20 rem buys the name
 * 101 px, enough for "Assurance-vie", and makes the band 56/44 at 1280 rather than three
 * quarters anywhere. Giving the name a line of its own inside the legend buys it the whole
 * 230 px and costs the ring's card a second line per share, which is height on the one row
 * that was asked to lose some -- and at 1920, where the ring already governs the row, that
 * height would be the row's.
 *
 * Not exported, unlike its sibling below: the only row laid out this way is the one
 * `DetailRows` draws a few lines down. The bottom row's three thirds are a different shape
 * and live in a different file, so they get the export and this one does not.
 *
 * **No `items-start`.** The two blocks share the row's height and finish on the same line,
 * which is the whole reason this is a grid: at 1280 the curve is the taller of the two on
 * all four perimeters measured (514 px against 422 on the securities category, 584 against
 * 358 on the current accounts), so `items-start` left between 92 and 226 px of empty paper
 * under the ring. Each block spends the row's height rather than being stretched into a
 * hole: the curve grows into it (`min-h` and `flex-1` on its chart) and the ring centres
 * itself in it. Neither block is told a height in pixels, and neither can be: the
 * securities category draws three legend rows where the savings one draws two.
 */
const DETAIL_BAND = 'grid gap-6 @[45rem]:grid-cols-[minmax(0,3fr)_minmax(17rem,1fr)]';

/**
 * The band the bottom row of three blocks lays itself out on: three equal thirds.
 *
 * `grid-cols-3` and not a proportion of its own, because none of the three asks for more
 * than the others: an ongoing charge, a sector split and a geographic one are three
 * readings of the same securities, and a reader compares them across rather than down.
 * The tracks are `minmax(0, 1fr)` by Tailwind's own definition, so a long sector name
 * cannot push its column past a third and take the width off its neighbours.
 *
 * **The fallback is three to one, at the same width the band above splits on.** Not three
 * to two: two thirds and a lone third on a second line is the shape this row already had
 * (the fee scanner beside the sectors, geography alone underneath), and it is the shape
 * that was being asked to go. Sharing the top row's one threshold is what keeps the two
 * rows changing shape together, so the panel is either three columns of blocks or one
 * column of blocks and never a mix of the two.
 *
 * They share the row's height and finish on the same line, which is the point of a row.
 * The fee scanner is the tallest at every width measured, and its chart is what spends
 * any height the other two hand back.
 */
export const DETAIL_TRIO = 'grid gap-6 @[45rem]:grid-cols-3';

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
       shape at the same width. `DistributionTab`'s own card declares `@container` too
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
