import { useTranslation } from 'react-i18next';
import { Cell, Pie, PieChart, Tooltip } from 'recharts';
import { progressRatio } from '@badlen/shared';
import { ChartFrame } from '../ChartFrame';
import { DonutTooltip } from '../DonutTooltip';
import { formatEur } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { useActiveSegment } from '../../lib/useActiveSegment';
import {
  familyHue,
  pocketShade,
  sharePercent,
  splitIntoPockets,
  type CategorySplit,
} from '../../lib/wealthScreen';

/** Clockwise from noon, like a clock face, on both rings so a family sits over its pocket. */
const ARC = { startAngle: 90, endAngle: -270 };

/** Recharts strokes every arc in the card's own colour: that stroke is the 2px gap. */
const GAP = { stroke: 'var(--surface)', strokeWidth: 2 };

// At 18px apart no 36px hit area fits beside the next, so under a finger the entry grows.
const ENTRY =
  'flex items-baseline gap-1.5 pointer-coarse:min-h-9 pointer-coarse:items-center rounded-[var(--radius-sm)] transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';

function Swatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="size-2.5 shrink-0 self-center rounded-[2px]"
      style={{ background: color }}
    />
  );
}

/**
 * The assets as two rings: the three pockets inside, each family outside over its pocket.
 *
 * The drawing is hidden from assistive technology because the legend under it says the
 * same thing in words, and the legend is where the keyboard reaches what the pointer does.
 */
export function WealthRing({ split }: { split: CategorySplit }) {
  const { t } = useTranslation('wealth');
  const { dim, highlight } = useActiveSegment();
  const pockets = splitIntoPockets(split.assets);
  // A current account in the red is still filed with the assets; it has no arc to draw.
  const drawn = (total: string) => Math.max(0, Number(total));
  const share = (total: string) => sharePercent(progressRatio(total, split.assetTotal) ?? 0);
  const pct = (total: string) => (progressRatio(total, split.assetTotal) ?? 0) * 100;

  const inner = pockets.map((pocket) => ({
    key: pocket.key,
    label: t(`accounts.pocket.${pocket.key}`),
    // The sum of what the outer ring draws, so the two rings end on the same angle.
    value: pocket.groups.reduce((sum, group) => sum + drawn(group.total), 0),
    pct: pct(pocket.total),
  }));
  const outer = pockets.flatMap((pocket) =>
    pocket.groups.map((group) => ({
      key: group.key,
      pocket: pocket.key,
      label: group.label,
      value: drawn(group.total),
      pct: pct(group.total),
    })),
  );
  // A family stays lit while its own pocket is the one pointed at.
  const lit = (key: string, pocket: string) => Math.max(dim(key), dim(pocket));

  return (
    <>
      <div className="relative mt-4 h-64 @[72rem]:mt-0 @[72rem]:w-64 @[72rem]:shrink-0">
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xs font-medium uppercase tracking-wider text-ink-faint">
            {t('allocation.assets')}
          </span>
          <span className="tnum font-display text-xl leading-none tracking-tight">
            <Money>{formatEur(split.assetTotal, { compact: true })}</Money>
          </span>
        </div>
        <ChartFrame aria-hidden className="h-full">
          <PieChart>
            <Pie
              data={inner}
              dataKey="value"
              nameKey="label"
              innerRadius={60}
              outerRadius={90}
              isAnimationActive={false}
              rootTabIndex={-1}
              {...ARC}
              {...GAP}
            >
              {inner.map((s) => (
                <Cell
                  key={s.key}
                  fill={pocketShade(s.key)}
                  fillOpacity={dim(s.key)}
                  {...highlight(s.key)}
                />
              ))}
            </Pie>
            <Pie
              data={outer}
              dataKey="value"
              nameKey="label"
              innerRadius={90}
              outerRadius={122}
              isAnimationActive={false}
              rootTabIndex={-1}
              {...ARC}
              {...GAP}
            >
              {outer.map((s) => (
                <Cell
                  key={s.key}
                  fill={familyHue(s.key)}
                  fillOpacity={lit(s.key, s.pocket)}
                  {...highlight(s.key)}
                />
              ))}
            </Pie>
            <Tooltip isAnimationActive={false} content={<DonutTooltip />} />
          </PieChart>
        </ChartFrame>
      </div>
      {/* Beside the ring the legend is as wide as its words, so it measures nothing itself. */}
      <div className="@container @[72rem]:min-w-0 @[72rem]:[container-type:normal]">
        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-xs @lg:grid-cols-[repeat(3,minmax(0,16rem))] @lg:text-sm @[72rem]:mt-0 @[72rem]:grid-cols-[repeat(3,auto)] @[72rem]:gap-x-7">
          {pockets.map((pocket) => (
            <div key={pocket.key} className="min-w-0">
              <p
                tabIndex={0}
                {...highlight(pocket.key)}
                className={`${ENTRY} font-semibold`}
                style={{ opacity: dim(pocket.key) }}
              >
                <Swatch color={pocketShade(pocket.key)} />
                {t(`accounts.pocket.${pocket.key}`)}
                <span className="tnum ml-auto">{share(pocket.total)}</span>
              </p>
              {/* The families hang off a rule under the pocket's swatch, their swatches under its name. */}
              <ul className="mt-1 ml-[4.5px] flex flex-col gap-0.5 py-0.5 pl-[10.5px] text-ink-soft shadow-[inset_1px_0_0_var(--line-strong)]">
                {pocket.groups.map((group) => (
                  <li
                    key={group.key}
                    tabIndex={0}
                    {...highlight(group.key)}
                    className={ENTRY}
                    style={{ opacity: lit(group.key, pocket.key) }}
                  >
                    <Swatch color={familyHue(group.key)} />
                    <span className="min-w-0">{group.label}</span>
                    <span className="tnum ml-auto whitespace-nowrap">{share(group.total)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
