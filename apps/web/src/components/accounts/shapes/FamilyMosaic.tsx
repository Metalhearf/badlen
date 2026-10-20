import { Tooltip, Treemap } from 'recharts';
import { TreeCell } from '../../AllocationCard';
import { ChartFrame } from '../../ChartFrame';
import { DonutTooltip } from '../../DonutTooltip';
import { formatEur } from '../../../lib/format';
import { usePrivacyFormat } from '../../../lib/privacy';
import { useActiveSegment } from '../../../lib/useActiveSegment';
import { familyGround, familyHue, type CategorySplit } from '../../../lib/wealthScreen';
import { familySegments, FamilyLegend } from './families';

/**
 * How square recharts tries to make a block. Its own default is the golden ratio, which
 * on a box this wide spends the lightest families as 17×3 slivers; at 1 the same share
 * comes out nearer a small square, which is what makes it pointable at a phone's width.
 */
const SQUARENESS = 1;

/**
 * What a tile's name is written with, the same on every one of them.
 *
 * A tile is a share of `--tint-max`, which is the largest share of a hue `--ink` still
 * holds on, so there is nothing left to choose here and nothing to veil: `wealthTints`
 * measures the whole grid.
 */
const LABEL_INK = { fill: 'var(--ink)', veil: false };

/**
 * The families as areas: a tile is as big as the family is worth.
 *
 * The one shape here that stays exact in front of a real imbalance. A band gives a family
 * worth a four-hundredth of the whole a length under a pixel; a tile has two dimensions
 * to spend it in.
 *
 * recharts squarifies, which is why this is not a column of stacked rows at a phone's
 * width: the layout answers the box it is given, and a narrow box is divided the other
 * way round rather than sliced. The labels shorten instead, block by block
 * (`cellLabel`).
 *
 * Hidden from the reading order and from the tab ring: every family it draws is named
 * with its share in the legend under it, and with its amount in the statement below that.
 */
export function FamilyMosaic({ split }: { split: CategorySplit }) {
  const pf = usePrivacyFormat();
  const { dim, highlight } = useActiveSegment();
  const segments = familySegments(split);

  return (
    <>
      {/* `segKey`, not `key`: React eats a prop of that name before any content element
          can read it, and the whole mosaic then greys out together instead of lighting
          one block. */}
      <ChartFrame aria-hidden className="mt-3 h-44 sm:h-56">
        <Treemap
          data={segments.map((segment) => ({
            ...segment,
            // The fill is a ground for the label, never the family's own colour: that one
            // is the outline below, and the mark in the legend.
            color: familyGround(segment.key),
            segKey: segment.key,
            size: segment.value,
          }))}
          dataKey="size"
          aspectRatio={SQUARENESS}
          isAnimationActive={false}
          content={
            <TreeCell
              dim={dim}
              money={(v) => pf.amount(formatEur(v, { compact: true }))}
              ink={() => LABEL_INK}
              edge={familyHue}
            />
          }
        >
          <Tooltip isAnimationActive={false} content={<DonutTooltip />} />
        </Treemap>
      </ChartFrame>
      <FamilyLegend segments={segments} dim={dim} highlight={highlight} />
    </>
  );
}
