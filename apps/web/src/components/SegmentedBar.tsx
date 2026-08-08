/**
 * The stripe pattern the fill is cut with: a 2 px dash, a 2 px gutter, repeated.
 *
 * A mask rather than N drawn elements, which is the whole point of doing it this way.
 * The fill keeps one continuous gradient and one exact width, so a 12.4 % bar is 12.4 %
 * of its rail to the pixel; generating segments would have to round the last one, and
 * the gradient would restart inside every segment instead of running the length of the
 * bar. The steps are absolute lengths, so the dashes of two bars sitting one above the
 * other line up whatever each bar is worth.
 */
const SEGMENTS = 'repeating-linear-gradient(to right, #000 0 2px, transparent 2px 4px)';

/**
 * How narrow the fill is allowed to get, in pixels.
 *
 * A share of 0.06 % is a third of a pixel on a 400 px rail, and a third of a pixel under
 * a stripe mask is nothing at all: the reader is shown an empty rail for a category that
 * exists. Six pixels is two whole dashes, which is the least that still reads as a bar
 * rather than as dust. It costs the exactness this component otherwise keeps, and only
 * for shares too small to have been comparable by length anyway.
 */
const MIN_FILL_PX = 6;

/**
 * A share, as a length: a full-width rail carrying the 100 %, and a fill whose width is
 * the share, cut into regular vertical dashes.
 *
 * **The rail stays visible.** It is what makes two bars comparable — without it a short
 * bar and a long one are two lengths with nothing to measure them against — so it is
 * drawn in `surface-2` rather than left as the card's own background.
 *
 * **The gradient starts from the caller's colour.** Each bar runs from the colour it is
 * given to a hue-shifted, slightly lighter version of that same colour, derived in oklch
 * rather than written out: a bar whose gradient ended on a colour shared with every other
 * bar would lose the colour code the rest of the page reads by. `background-color` carries
 * the flat colour under it, so a browser that cannot parse the relative-colour gradient
 * drops the gradient alone and draws the plain bar instead of nothing.
 *
 * Decorative by construction: this draws a figure that is always written out in words
 * beside it, so it is hidden from the reading order and never announced twice.
 */
export function SegmentedBar({
  pct,
  color,
  height = 8,
  className,
}: {
  /** The share this bar is, between 0 and 100. Above 100 fills the rail; at or below 0 leaves it empty. */
  pct: number;
  /** The fill's own colour, as a CSS colour or a token reference. */
  color: string;
  /** Rail height in pixels. The dashes need room: below 6 px they read as a dotted line. */
  height?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={`block w-full overflow-hidden rounded-full bg-surface-2 ${className ?? ''}`}
      style={{ height }}
    >
      {pct > 0 && (
        <span
          className="block h-full rounded-full"
          style={{
            width: `${Math.min(100, pct)}%`,
            minWidth: MIN_FILL_PX,
            backgroundColor: color,
            backgroundImage: `linear-gradient(to right, ${color}, oklch(from ${color} calc(l + 0.08) c calc(h + 42)))`,
            maskImage: SEGMENTS,
            WebkitMaskImage: SEGMENTS,
          }}
        />
      )}
    </span>
  );
}
