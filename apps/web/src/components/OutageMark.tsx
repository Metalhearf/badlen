import { useTranslation } from 'react-i18next';

/**
 * Drawing the points that were taken while a source was down.
 *
 * The freshness of the day travels with every stored point, and the sentence under a
 * curve says how many of them were understated. It cannot say *which*: a sentence has
 * no way to point at a day. So the curve drew a point taken during an outage exactly
 * like every other one, and the dip it leaves reads as a fall that never happened.
 *
 * The mark is a shape and a stroke, never a hue: a dashed segment on either side of
 * the point and a hollow ring on the point itself. This project audits its own
 * contrast, and a cue carried by colour alone is no cue at all for a reader who
 * cannot separate the two colours. The dash and the ring survive a greyscale print,
 * a colour-blind eye and a dark theme, and they are what the legend describes.
 *
 * Nothing here is permanent: `outageSplit` leaves every value on the solid side when
 * no drawn point is incomplete, so a healthy history carries neither mark nor legend.
 */

/** A drawn point that knows whether the valuation behind it was complete. */
export interface FreshnessPoint {
  incomplete: boolean;
}

/** The dash the marked segments and the legend swatch share, so they cannot drift. */
const OUTAGE_DASH = '2 4';

/**
 * Splits one value of a series in two: what a solid line may draw, and what has to be
 * drawn dashed.
 *
 * A segment joins two points, so it belongs to the dashed side as soon as *either* end
 * is incomplete. That is why the dashed side keeps the neighbours of a marked point
 * and the solid side drops the marked point itself: with `connectNulls` off on both
 * lines, every segment is drawn exactly once, by whichever of the two owns it.
 */
export function outageSplit<T extends FreshnessPoint>(
  rows: T[],
  value: (row: T) => number,
): Array<T & { solidValue: number | null; outageValue: number | null }> {
  return rows.map((row, i) => {
    const touchesOutage = row.incomplete || !!rows[i - 1]?.incomplete || !!rows[i + 1]?.incomplete;
    return {
      ...row,
      solidValue: row.incomplete ? null : value(row),
      outageValue: touchesOutage ? value(row) : null,
    };
  });
}

/** Whether any drawn point carries the mark, which is what puts the legend on screen. */
export function hasOutagePoint(rows: FreshnessPoint[]): boolean {
  return rows.some((r) => r.incomplete);
}

/** The dash pattern to give the line that draws the marked segments. */
export const outageDash = OUTAGE_DASH;

/**
 * The ring drawn on a marked point, and nothing at all on the others.
 *
 * Hollow rather than filled, and larger than the line is thick, so it reads as a
 * different kind of point and not as a slightly different colour. Recharts clones this
 * element per point with the coordinates and the row it belongs to.
 */
export function OutageDot(props: {
  cx?: number;
  cy?: number;
  payload?: FreshnessPoint;
  stroke?: string;
}) {
  const { cx, cy, payload, stroke } = props;
  if (!payload?.incomplete || cx === undefined || cy === undefined) return null;
  return (
    <circle
      cx={cx}
      cy={cy}
      r={4}
      fill="var(--surface)"
      stroke={stroke ?? 'var(--ink-faint)'}
      strokeWidth={2}
    />
  );
}

/**
 * What the mark means, in words, beside a drawing of the mark itself.
 *
 * A list item like the other legend entries, so it sits in the same `<ul>` and reads
 * in the same voice. The swatch is the very shape used on the curve rather than a
 * colour chip: the reader compares a picture to a picture.
 */
export function OutageLegendItem({ color = 'var(--ink-faint)' }: { color?: string }) {
  const { t } = useTranslation('wealth');
  return (
    <li className="flex items-center gap-2">
      <svg
        aria-hidden="true"
        width="26"
        height="10"
        viewBox="0 0 26 10"
        className="shrink-0 overflow-visible"
      >
        <line
          x1="0"
          y1="5"
          x2="26"
          y2="5"
          stroke={color}
          strokeWidth="2"
          strokeDasharray={OUTAGE_DASH}
        />
        <circle cx="13" cy="5" r="4" fill="var(--surface)" stroke={color} strokeWidth="2" />
      </svg>
      <span>{t('freshness.outageLegend')}</span>
    </li>
  );
}
