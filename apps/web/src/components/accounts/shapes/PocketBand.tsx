import { useTranslation } from 'react-i18next';
import { progressRatio } from '@badlen/shared';
import { formatEur } from '../../../lib/format';
import { Money } from '../../../lib/privacy';
import { useBoxWidth } from '../../../lib/useNarrowerThan';
import {
  pocketGround,
  sharePercent,
  splitIntoPockets,
  type CategorySplit,
  type PocketGroup,
} from '../../../lib/wealthScreen';
import { HoverCard } from '../../HoverCard';

/**
 * How wide a segment has to be to write its own line inside itself. The threshold is the
 * text and not a share of the total, because a tenth of the assets is wide on a desk and
 * narrow in a hand: measured in the browser, the longest of the six lines the two
 * languages spell is « Immobilisé · 73 % » at 100,7 px, and this is that plus the
 * segment's padding and the digit a hundred percent would add.
 */
const LABEL_MIN = 128;

/** A line of text and the air around it, never a hairline: this band is read, not seen. */
const BAND_HEIGHT = 'h-11';

/**
 * The shape of the whole, as a band of the three pockets carrying what they say.
 *
 * Three segments and not eight families: at a phone's width the two lightest families of
 * the demonstration account measure 0,95 px, which the browser rounds away or folds into
 * a neighbour. The mosaic beside this takes the families, where a share has two
 * dimensions to be spent in rather than one.
 *
 * The heaviest leads, which the maintainer asked for and which costs this: the order follows
 * the amounts, so the day the placed money passes the tied-up money the colours change
 * places. The statement under the band is what keeps the fixed order.
 *
 * Out of the reading order: nothing here is said that the statement does not say in
 * words, pocket by pocket, with its total and its share.
 */
export function PocketBand({ split }: { split: CategorySplit }) {
  const { t } = useTranslation('wealth');
  // Measured rather than asked of a container query, which can only answer one threshold
  // and there is one per segment. Zero until the first layout, which `useLayoutEffect`
  // settles before the frame is painted; until then the legend carries every pocket.
  const { ref, width } = useBoxWidth();
  const pockets = splitIntoPockets(split.assets)
    .map((pocket) => ({ ...pocket, share: progressRatio(pocket.total, split.assetTotal) ?? 0 }))
    .filter((pocket) => pocket.share > 0)
    .sort((x, y) => y.share - x.share);
  const line = (pocket: { key: string; share: number }) =>
    `${t(`accounts.pocket.${pocket.key}`)} · ${sharePercent(pocket.share)}`;
  const names = (share: number) => share * width >= LABEL_MIN;
  const unnamed = pockets.filter((pocket) => !names(pocket.share));

  return (
    <>
      <span aria-hidden ref={ref} className={`mt-3 flex gap-1 ${BAND_HEIGHT}`}>
        {pockets.map((pocket) => (
          <span
            key={pocket.key}
            className="flex min-w-0"
            // `flexBasis: 0` is what makes the grow factor the whole of the division: on
            // `auto` a segment would start at the width of its own label.
            style={{ flexGrow: pocket.share, flexBasis: 0 }}
          >
            <HoverCard
              className="w-full"
              title={line(pocket)}
              body={<PocketDetail pocket={pocket} />}
              cardClassName="w-64"
            >
              <span
                className={`flex w-full items-center overflow-hidden rounded-[3px] px-[9px] ${BAND_HEIGHT}`}
                // `overflow-hidden` is what lets a segment shrink under its own label
                // rather than push the band wider than the card.
                style={{ backgroundColor: pocketGround(pocket.key) }}
              >
                {names(pocket.share) && (
                  <span className="text-xs font-medium whitespace-nowrap">{line(pocket)}</span>
                )}
              </span>
            </HoverCard>
          </span>
        ))}
      </span>
      {/* Only what the band could not say, so it reads differently at two widths: a
          segment wide enough to carry its own name has already said it. */}
      {unnamed.length > 0 && (
        <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-soft">
          {unnamed.map((pocket) => (
            <span key={pocket.key} className="flex items-center gap-1.5 whitespace-nowrap">
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-[2px]"
                style={{ backgroundColor: pocketGround(pocket.key) }}
              />
              {line(pocket)}
            </span>
          ))}
        </p>
      )}
    </>
  );
}

/**
 * What a pocket is, under the pointer. The families are the half the band cannot draw: a
 * pocket is a sum of two or three of them and the drawing says only how big the sum is.
 */
function PocketDetail({ pocket }: { pocket: PocketGroup }) {
  const { t } = useTranslation('wealth');
  const accounts = pocket.groups.reduce((count, group) => count + group.accounts.length, 0);
  return (
    <>
      <span className="tnum text-ink">
        <Money>{formatEur(pocket.total)}</Money>
      </span>
      {'\n'}
      {pocket.groups.map((group) => group.label).join(' · ')}
      {'\n'}
      {t('accounts.accountCount', { count: accounts })}
    </>
  );
}
