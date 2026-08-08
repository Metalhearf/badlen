/**
 * How many segments the rail is cut into, and how much of one is gutter.
 *
 * Twenty is what makes the count readable rather than merely visible: a segment is five
 * percent, so a reader who counts four segments has read twenty percent without dividing
 * by anything. On the cards this bar is drawn on, the rail is 280 to 330 px wide, which
 * puts a segment at 14 to 16 px and leaves 11 to 13 px of colour once the gutter is taken
 * off. The bar it replaces drew 2 px of colour for 2 px of gutter: at that step the eye
 * reads a texture laid over a length, not a row of units, which is exactly the complaint.
 *
 * The gutter is a share of the segment rather than a fixed number of pixels, because the
 * whole grid is expressed against the rail's own width and one absolute length among the
 * relative ones would have to be written `calc()`. Roughly a quarter of the segment holds
 * the gap open at every width this bar is drawn at: 3 to 4 px on a card, 1.5 px on a rail
 * half that size, still a gap.
 */
const SEGMENT_COUNT = 20;
const GUTTER_SHARE = 0.24;

const STEP_PCT = 100 / SEGMENT_COUNT;
const DASH = `${STEP_PCT * (1 - GUTTER_SHARE)}%`;
const STEP = `${STEP_PCT}%`;

/**
 * The grid, as a mask: a segment, a gutter, repeated across the rail.
 *
 * It sits on the rail rather than on the fill, and that placement is the component. One
 * mask box means the lit segments and the unlit ones are cut by the same gradient, so
 * they cannot drift apart: the fill is a child of the masked element, and an ancestor's
 * mask cuts its descendants with it. Put the mask on the fill instead and the two grids
 * would resolve their percentage steps against two different widths, which is a fill of
 * stripes floating over a track of stripes that do not line up.
 *
 * The steps are relative because the drawn length is quantised to them (see `litSegments`);
 * absolute steps would put a whole number of segments at a different share on every card
 * width. Every card in the grid is the same width, so the segments still line up column
 * to column, which is what the absolute steps were bought for.
 */
const GRID = `repeating-linear-gradient(to right, #000 0 ${DASH}, transparent ${DASH} ${STEP})`;

/**
 * The share, as a whole number of segments.
 *
 * **The drawn length is quantised and the value is not.** A segmented bar says "k of 20";
 * a partial last segment says neither one thing nor the other, since a segment two thirds
 * lit is a unit the reader cannot count and a length they cannot measure. What is lost is
 * up to half a segment of drawing accuracy, and it is lost nowhere else: every card that
 * carries this bar writes the exact percentage beside it, to the decimal when the decimal
 * matters. Nearest rather than upward, so the drawn length is as close to the share as the
 * grid allows in both directions.
 *
 * One segment is the floor, and it replaces the six-pixel minimum the striped fill needed.
 * A share of 0.3 % rounds to nothing, and an empty rail for a category that exists is a
 * lie the bar tells about the very thing it is there to show. A segment lit for a share
 * below half a segment overstates a length nobody was going to compare; an empty rail
 * denies a category the reader can see named above it.
 */
function litSegments(pct: number): number {
  const exact = (Math.min(100, pct) / 100) * SEGMENT_COUNT;
  return Math.max(1, Math.round(exact));
}

/**
 * A share, as a row of segments: twenty of them across the rail, the first k lit.
 *
 * **The unlit segments are drawn too.** They are the whole reason this reads as a count
 * rather than as a bar with a pattern on it: without the grid behind it, a lit length has
 * nothing to be a length *of*, and the eye falls back to comparing two bars. With it, four
 * lit out of twenty is a figure that can be read off the card. They are the caller's own
 * colour mixed down to a fifth rather than a surface token, so the row stays legible when
 * the card takes its hover background, and so an unlit segment still belongs to the
 * category it is counting.
 *
 * **The gradient starts from the caller's colour.** Each bar runs from the colour it is
 * given to a hue-shifted, slightly lighter version of that same colour, derived in oklch
 * rather than written out: a bar whose gradient ended on a colour shared with every other
 * bar would lose the colour code the rest of the page reads by. `background-color` carries
 * the flat colour under it, so a browser that cannot parse the relative-colour gradient
 * drops the gradient alone and draws the plain segments instead of nothing.
 *
 * **Square corners, and no rounding anywhere.** A radius on the rail would clip the first
 * and last segments into crescents, which is to say it would draw nineteen units and two
 * offcuts. Every segment is the same rectangle as every other one.
 *
 * Decorative by construction: this draws a figure that is always written out in words
 * beside it, so it is hidden from the reading order and never announced twice.
 */
export function SegmentedBar({
  pct,
  color,
  height = 10,
  className,
}: {
  /** The share this bar is, between 0 and 100. Above 100 lights every segment; at or below 0 lights none. */
  pct: number;
  /** The fill's own colour, as a CSS colour or a token reference. */
  color: string;
  /** Rail height in pixels. A segment is a rectangle: below 6 px the row reads as a dashed line. */
  height?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={`block w-full ${className ?? ''}`}
      style={{
        height,
        backgroundColor: `color-mix(in oklab, ${color} 20%, transparent)`,
        maskImage: GRID,
        WebkitMaskImage: GRID,
      }}
    >
      {pct > 0 && (
        <span
          className="block h-full"
          style={{
            width: `${litSegments(pct) * STEP_PCT}%`,
            backgroundColor: color,
            backgroundImage: `linear-gradient(to right, ${color}, oklch(from ${color} calc(l + 0.08) c calc(h + 42)))`,
          }}
        />
      )}
    </span>
  );
}
