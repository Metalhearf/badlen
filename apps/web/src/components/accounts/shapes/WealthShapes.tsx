import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { usePersistentState } from '../../../lib/usePersistentState';
import { PREF_WEALTH_SHAPE_KEY } from '../../../lib/preferences';
import type { CategorySplit } from '../../../lib/wealthScreen';
import { IconBand, IconFineGrid, IconGrid, type AppIcon } from '../../icons';
import { ViewToggle } from '../../NetWorthChartCard';
import { PocketBand } from './PocketBand';
import { FamilyMosaic } from './FamilyMosaic';
import { FamilyWall } from './FamilyWall';

/** One way of drawing the same assets: what it is called, its glyph, and the drawing. */
interface WealthShape {
  key: string;
  /** Under `accounts.shape.`, in both languages. */
  labelKey: string;
  Icon: AppIcon;
  View: ComponentType<{ split: CategorySplit }>;
}

/**
 * The shapes the screen offers, in the order the chips draw them.
 *
 * This list is the whole of what ties the three together, deliberately: the maintainer said
 * he may end up throwing one away, so withdrawing a shape is this entry and the file it
 * names. Nothing is shared between two views but the split they are handed, and a stored
 * choice naming a shape that no longer exists falls back on the first rather than drawing
 * nothing.
 *
 * The band leads because it is the honest default: it divides the three pockets, where no
 * share is minuscule, while the two family shapes have a traîne to keep visible and are
 * the reader's to ask for.
 */
const WEALTH_SHAPES: WealthShape[] = [
  { key: 'band', labelKey: 'band', Icon: IconBand, View: PocketBand },
  { key: 'mosaic', labelKey: 'mosaic', Icon: IconGrid, View: FamilyMosaic },
  { key: 'wall', labelKey: 'wall', Icon: IconFineGrid, View: FamilyWall },
];

/**
 * The drawing at the top of the wealth screen, and the chips that choose which one it is.
 *
 * Three answers to one question — what is this wealth made of — and the reader picks the
 * one that answers theirs: the band compares the three pockets, the mosaic gives every
 * family an area to the euro, the wall keeps the lightest families visible. The pick is
 * remembered between visits, like the composition/curve pick on the Synthèse.
 */
export function WealthShapes({ split }: { split: CategorySplit }) {
  const { t } = useTranslation('wealth');
  const [chosen, setChosen] = usePersistentState<string>(
    PREF_WEALTH_SHAPE_KEY,
    WEALTH_SHAPES[0]!.key,
  );
  const shape = WEALTH_SHAPES.find((it) => it.key === chosen) ?? WEALTH_SHAPES[0]!;

  return (
    <>
      <div className="mt-3 flex justify-end">
        <ViewToggle
          view={shape.key}
          onChange={setChosen}
          label={t('accounts.shape.label')}
          options={WEALTH_SHAPES.map((it) => ({
            value: it.key,
            label: t(`accounts.shape.${it.labelKey}`),
            Icon: it.Icon,
          }))}
        />
      </div>
      <shape.View split={split} />
    </>
  );
}
