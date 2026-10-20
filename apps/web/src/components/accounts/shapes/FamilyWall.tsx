import { useActiveSegment } from '../../../lib/useActiveSegment';
import type { CategorySplit } from '../../../lib/wealthScreen';
import { HoverCard } from '../../HoverCard';
import { familySegments, FamilyDetail, FamilyLegend, type FamilySegment } from './families';

/** One square per percent of the whole, four rows of twenty-five. */
const TILES = 100;
const COLUMNS = 25;

/** The part of one square one family holds: its mark, and the fraction it covers. */
export interface WallSlice {
  key: string;
  color: string;
  share: number;
}

/**
 * The ribbon, square by square.
 *
 * A square covers one percent, so the borders between families fall *inside* squares and
 * the next family carries on in the square the last one stopped in. That leaves no gap
 * anywhere and no floor under any family.
 *
 * A shared square is cut into one element per family rather than painted with a gradient:
 * a gradient draws the same picture and cannot be pointed at, since the pointer would
 * land on the square and light whichever family was written first.
 */
export function wallTiles(segments: FamilySegment[], tiles: number): WallSlice[][] {
  const bounds: { segment: FamilySegment; from: number; to: number }[] = [];
  let filled = 0;
  for (const segment of segments) {
    const from = filled;
    filled += (segment.pct / 100) * tiles;
    bounds.push({ segment, from, to: filled });
  }
  // The shares are divided one family at a time, so their sum lands a hair either side of
  // the whole: the last is run to the end rather than leaving a square nobody paints.
  const last = bounds[bounds.length - 1];
  if (last) last.to = tiles;

  return Array.from({ length: tiles }, (_, index) => {
    const covering = bounds.filter((bound) => bound.to > index && bound.from < index + 1);
    return covering.map((bound) => ({
      key: bound.segment.key,
      color: bound.segment.color,
      share: Math.min(index + 1, bound.to) - Math.max(index, bound.from),
    }));
  });
}

/**
 * The families as a hundred squares, the traîne included.
 *
 * The one shape of the three that keeps a family worth a quarter of a percent visible at
 * a phone's width, because a square has a size of its own where a proportional length has
 * none. It is also the shortest: four rows are seventy pixels on a phone.
 *
 * The squares touch. Two neighbours of one family then read as one shape and the whole
 * reads as what it is, a ribbon folded into four rows rather than four stacked bars, and
 * the seam between two rows carries a family across it. Only the ribbon's own four
 * corners are rounded, which closes it without cutting it anywhere inside. Nothing
 * separates two families but the change of colour: measured over the twenty-four
 * palettes, the closest two family grounds ever come is 0,034 of oklab distance
 * (ayu light, Livrets against Immobilier), which is above the step a large flat area
 * makes visible, so no border is drawn.
 *
 * Pointing at a family lights it, dims the rest rather than brightening its own squares,
 * which would move the colour the reader is trying to recognise, and opens the bubble the
 * band opens on a pocket. On a square two families share it is the half under the pointer
 * that answers, and the bubble is titled with that family's name.
 *
 * Hidden from the reading order and from the tab ring, like the two shapes beside it: a
 * hundred squares would be a hundred stops, and the legend under it names every family.
 */
export function FamilyWall({ split }: { split: CategorySplit }) {
  const { dim, highlight } = useActiveSegment();
  const segments = familySegments(split);
  const tiles = wallTiles(segments, TILES);
  const named = new Map(segments.map((segment) => [segment.key, segment]));

  return (
    <>
      {/* `overflow-hidden` is what makes the four corners round a ribbon drawn by a
          hundred opaque children; it is also why every bubble below is detached, since
          it would otherwise be cut off at this edge and never seen. */}
      <span
        aria-hidden
        className="mt-3 grid overflow-hidden rounded-[3px]"
        style={{ gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))` }}
      >
        {tiles.map((slices, index) => (
          <span key={index} className="flex aspect-square">
            {slices.map((slice) => (
              <span
                key={slice.key}
                className="flex"
                // `flexBasis: 0` is what makes the share the whole of the division; on
                // `auto` the two halves of a shared square would start at their content.
                style={{ flexGrow: slice.share, flexBasis: 0 }}
              >
                <HoverCard
                  className="w-full"
                  detached
                  title={named.get(slice.key)?.label}
                  body={<FamilyDetail segment={named.get(slice.key)!} />}
                  cardClassName="w-56"
                >
                  <span
                    {...highlight(slice.key)}
                    className="h-full w-full transition-opacity"
                    style={{ backgroundColor: slice.color, opacity: dim(slice.key) }}
                  />
                </HoverCard>
              </span>
            ))}
          </span>
        ))}
      </span>
      <FamilyLegend segments={segments} dim={dim} highlight={highlight} />
    </>
  );
}
