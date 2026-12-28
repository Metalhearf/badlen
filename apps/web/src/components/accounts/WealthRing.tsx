import { useTranslation } from 'react-i18next';
import { Cell, Pie, PieChart } from 'recharts';
import { progressRatio } from '@badlen/shared';
import { ChartFrame } from '../ChartFrame';
import { formatEur } from '../../lib/format';
import { Money } from '../../lib/privacy';
import type { useActiveSegment } from '../../lib/useActiveSegment';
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
export function WealthRing({
  split,
  segment,
}: {
  split: CategorySplit;
  /** Shared with the statement under it, so a row pointed at there lights its arc here. */
  segment: ReturnType<typeof useActiveSegment>;
}) {
  const { t } = useTranslation('wealth');
  const { active, dim, highlight } = segment;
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
  const pocket = pockets.find((p) => p.key === active);
  const shown = pocket
    ? {
        label: t(`accounts.pocket.${pocket.key}`),
        total: pocket.total,
        families: pocket.groups.length,
      }
    : pockets.flatMap((p) => p.groups).find((g) => g.key === active);

  return (
    <>
      <div className="relative mt-4 h-64 @[64rem]:mt-0 @[64rem]:w-64 @[64rem]:shrink-0">
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          {shown ? (
            // An echo of the legend entry in focus, which says the same words itself.
            <div aria-hidden className="flex max-w-28 flex-col items-center gap-0.5">
              <span className="max-w-full truncate text-xs font-medium text-ink-soft">
                {shown.label}
              </span>
              <span className="tnum font-display text-xl leading-none tracking-tight">
                <Money>{formatEur(shown.total, { compact: true })}</Money>
              </span>
              <span className="tnum text-xs text-ink-faint">{share(shown.total)}</span>
              {'families' in shown && (
                <span className="text-xs text-ink-faint">
                  {t('accounts.familyCount', { count: shown.families })}
                </span>
              )}
            </div>
          ) : (
            <>
              <span className="text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('allocation.assets')}
              </span>
              <span className="tnum font-display text-xl leading-none tracking-tight">
                <Money>{formatEur(split.assetTotal, { compact: true })}</Money>
              </span>
            </>
          )}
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
          </PieChart>
        </ChartFrame>
      </div>
      {/* Beside the ring the legend is as wide as its words, so it measures nothing itself.
          On a narrow card it is gone: the ledger under the ring says every share again. */}
      <div className="@container @[64rem]:min-w-0 @[64rem]:[container-type:normal]">
        <div className="mt-4 grid gap-x-4 gap-y-3 text-xs @max-lg:hidden @lg:grid-cols-[repeat(3,minmax(0,16rem))] @lg:text-sm @[64rem]:mt-0 @[64rem]:grid-cols-[repeat(3,auto)] @[64rem]:gap-x-3 @[64rem]:text-xs @[80rem]:gap-x-7 @[80rem]:text-sm">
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
                <span className="sr-only">
                  <Money>{formatEur(pocket.total)}</Money>
                </span>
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
                    <span className="sr-only">
                      <Money>{formatEur(group.total)}</Money>
                    </span>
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
