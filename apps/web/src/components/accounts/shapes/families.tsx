import { useTranslation } from 'react-i18next';
import { progressRatio } from '@badlen/shared';
import { formatEur } from '../../../lib/format';
import { Money } from '../../../lib/privacy';
import { familyGround, sharePercent, type CategorySplit } from '../../../lib/wealthScreen';

/** One family, as a drawing needs it: what to paint, how much of the whole, what to call it. */
export interface FamilySegment {
  key: string;
  label: string;
  /** The family's mark, the one the statement under the drawing wears too. */
  color: string;
  value: number;
  /** Out of a hundred, unrounded: the wall cuts its squares on this. */
  pct: number;
  /** How many envelopes the family adds up, which only the hover bubble says. */
  accounts: number;
}

/**
 * The families of the statement, heaviest first.
 *
 * Heaviest first and not the statement's own order, which runs by pocket: a drawing is
 * read as a ranking and the maintainer asked for the biggest block to lead. A family worth
 * nothing is left out rather than drawn with no area, since a mark with no area is one
 * nobody can point at; the statement still lists it.
 */
export function familySegments(split: CategorySplit): FamilySegment[] {
  return split.assets
    .map((group) => ({
      key: group.key,
      label: group.label,
      color: familyGround(group.key),
      value: Number(group.total),
      pct: (progressRatio(group.total, split.assetTotal) ?? 0) * 100,
      accounts: group.accounts.length,
    }))
    .filter((segment) => segment.pct > 0)
    .sort((x, y) => y.pct - x.pct);
}

/**
 * What the two family drawings are read with: every family named, in its own colour.
 *
 * Every one, where the band's legend names only what it could not write: a mosaic tile
 * too small for a name and a square of the wall carry no words at all, so a legend that
 * left families out would leave colours nobody can put a name to. The amounts are in the
 * statement below, and the mosaic puts them in its own bubble.
 *
 * Hovering a row lights its family in the drawing and the other way round, the one link
 * `useActiveSegment` holds for every chart of the app.
 */
export function FamilyLegend({
  segments,
  dim,
  highlight,
}: {
  segments: FamilySegment[];
  dim: (key: string) => number;
  highlight: (key: string) => { onMouseEnter: () => void; onMouseLeave: () => void };
}) {
  return (
    <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-soft">
      {segments.map((segment) => (
        <span
          key={segment.key}
          {...highlight(segment.key)}
          className="flex items-center gap-1.5 whitespace-nowrap transition-opacity"
          style={{ opacity: dim(segment.key) }}
        >
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-[2px]"
            style={{ backgroundColor: segment.color }}
          />
          {segment.label} · {sharePercent(segment.pct / 100)}
        </span>
      ))}
    </p>
  );
}

/**
 * What a family is, under the pointer: the bubble the band already opens on a pocket,
 * carrying the figures a square of the wall has no room to write.
 *
 * The name is the title rather than a line of the body, which is what tells the reader
 * which of the two families a shared square was pointing at.
 */
export function FamilyDetail({ segment }: { segment: FamilySegment }) {
  const { t } = useTranslation('wealth');
  return (
    <>
      <span className="tnum text-ink">
        <Money>{formatEur(segment.value)}</Money>
      </span>
      {'\n'}
      {sharePercent(segment.pct / 100)}
      {'\n'}
      {t('accounts.accountCount', { count: segment.accounts })}
    </>
  );
}
