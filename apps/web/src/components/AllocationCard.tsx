import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip, Treemap } from 'recharts';
import {
  accountCategoryOf,
  apportionPercents,
  isLiabilityAccount,
  splitAllocation,
  type AssetClass,
} from '@badlen/shared';
import { Card, Chip, Select } from './ui';
import { DonutTooltip } from './DonutTooltip';
import { InfoDot } from './HoverCard';
import { IconPie, IconGrid } from './icons';
import { formatEur, formatPercent } from '../lib/format';
import { Money, usePrivacyFormat } from '../lib/privacy';
import { useActiveSegment } from '../lib/useActiveSegment';
import {
  ASSET_CLASS_COLOR,
  assetClassLabel,
  categoryLabel,
  CATEGORY_COLOR,
  PALETTE,
} from '../lib/assetClasses';

interface AllocAccount {
  id: string;
  name: string;
  type: string;
  assetClass: AssetClass;
  valueEur: string;
  /** Read only by the "type" grouping; see `keyOf`. */
  realEstateKind?: string | null;
}
interface Segment {
  key: string;
  label: string;
  value: number;
  pct: number;
  color: string;
}
type Grouping = 'actif' | 'type' | 'classe';

const GROUP_LABEL_KEY: Record<Grouping, string> = {
  actif: 'allocation.groupByAsset',
  type: 'allocation.groupByType',
  classe: 'allocation.groupByClass',
};

/**
 * Ring segments plus what the ring cannot draw, for one grouping.
 *
 * The rule (what an asset is, what the shares divide by, what happens to a
 * balance in the red) comes from `splitAllocation` in the shared package: the
 * same call the API makes to build the allocation it serves. A second
 * implementation here would be free to disagree with it: an overdrawn account
 * dropped rather than counted makes the ring announce a total the API does not
 * serve, short by the amount of the overdraft.
 */
function buildSegments(
  accounts: AllocAccount[],
  group: Grouping,
): { grossAssets: number; segments: Segment[]; overdrawn: Segment[] } {
  const keyOf = (a: AllocAccount) => {
    if (group === 'actif') return a.id;
    // The same filing the wealth list uses, and for the reason written on it: this ring
    // and that list are on one screen, and a share of paper real estate cannot be its own
    // category in one and a house in the other.
    return group === 'type' ? accountCategoryOf(a) : a.assetClass;
  };
  const split = splitAllocation(
    accounts.map((a) => ({
      key: keyOf(a),
      valueEur: a.valueEur,
      liability: isLiabilityAccount(a.type),
    })),
  );

  const nameOf = new Map(accounts.map((a) => [a.id, a.name]));
  const label = (key: string) => {
    if (group === 'actif') return nameOf.get(key) ?? key;
    return group === 'type' ? categoryLabel(key) : assetClassLabel(key);
  };
  // The shares are shown at one decimal, and the legend is a column of them under a
  // ring that is all of the assets: they have to add up to a hundred, which rounding
  // each on its own does not guarantee. `apportionPercents` is the one rule for that,
  // applied to the drawn shares only (a balance in the red is not part of the hundred
  // and keeps its own rounding). The arcs are drawn from `value`, so what the ring
  // shows is untouched by this.
  const decorate = (
    shares: { key: string; valueEur: string; pct: number }[],
    color: (key: string, index: number) => string,
    apportion = false,
  ): Segment[] => {
    const shown = apportion ? apportionPercents(shares.map((s) => s.pct)) : null;
    return shares.map((s, i) => ({
      key: s.key,
      label: label(s.key),
      value: Number(s.valueEur),
      pct: shown ? shown[i]! : s.pct,
      color: color(s.key, i),
    }));
  };

  return {
    grossAssets: Number(split.grossAssets),
    segments: decorate(
      split.assets,
      (key, i) => {
        if (group === 'actif') return PALETTE[i % PALETTE.length]!;
        return group === 'type'
          ? (CATEGORY_COLOR[key] ?? 'var(--c-other)')
          : ASSET_CLASS_COLOR[key as AssetClass];
      },
      true,
    ),
    overdrawn: decorate(split.overdrawn, () => 'var(--negative)'),
  };
}

export function AllocationCard({
  accounts,
  netWorth,
  className,
}: {
  accounts: AllocAccount[];
  /** Current valuation, for the one line naming the gap with net worth. */
  netWorth?: { gross: string; liabilities: string; net: string };
  className?: string;
}) {
  const { t } = useTranslation('wealth');
  const pf = usePrivacyFormat();
  const [group, setGroup] = useState<Grouping>('classe');
  const [view, setView] = useState<'pie' | 'treemap'>('pie');
  const { active, dim, highlight } = useActiveSegment();

  const { grossAssets, segments, overdrawn } = useMemo(
    () => buildSegments(accounts, group),
    [accounts, group],
  );
  // The gap the ring does not show: everything net worth deducts from the assets.
  const gap = netWorth ? Number(netWorth.gross) - Number(netWorth.net) : 0;

  return (
    <Card className={`animate-rise ${className ?? ''}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {/* The title and its mark are one item of the wrapping row, not two: the row
            below still has to be able to drop under them whole at a narrow width,
            which it cannot do if the mark is a third item free to wrap on its own.
            The note the mark carries only exists when there is a gap to explain --
            without a debt there is no difference between the ring and net worth, and
            a permanent mark would open on an explanation of nothing. */}
        <div className="flex min-w-0 items-center gap-1.5">
          <h2 className="font-display text-lg tracking-tight">{t('allocation.title')}</h2>
          {gap > 0 && (
            <InfoDot
              text={t('allocation.gapNote', {
                amount: pf.amount(formatEur(gap, { decimals: 0 })),
              })}
              title={t('allocation.title')}
            />
          )}
        </div>
        {/* The row wraps under its title when it must, but wrapping alone left the
            pair at the width of its contents: half the dashboard is narrower than
            that, and the two view buttons sat past the right edge of the page. */}
        <div className="flex min-w-0 items-center gap-2">
          <Select
            value={group}
            onChange={setGroup}
            options={(Object.keys(GROUP_LABEL_KEY) as Grouping[]).map((g) => ({
              value: g,
              label: t(GROUP_LABEL_KEY[g]),
            }))}
          />
          {/* 28px square each, and the two of them 4px apart: the smallest pair of
              targets on Synthèse. Same 44px floor as the rest of the shell, for a
              coarse pointer only, so the pair keeps its compact look beside the
              grouping select wherever a pointer is the tool.

              The frame is this card's own and the chips inside it are the app's, which
              is the whole point: this pair and the wealth curve's two controls sit on
              one screen asking the same kind of question, and they were three drawings
              of it. The hand-written pair that used to be here named its choice with a
              `--surface-2` fill, which is 1.06:1 against the card it sits on and so says
              nothing at all; `Chip` says what replaced it and why. */}
          <div
            className="flex gap-1 rounded-[var(--radius-sm)] border border-line bg-surface p-0.5"
            role="group"
            aria-label={t('allocation.viewLabel')}
          >
            <Chip
              icon
              active={view === 'pie'}
              aria-pressed={view === 'pie'}
              onClick={() => setView('pie')}
              aria-label={t('allocation.viewPie')}
            >
              <IconPie width={16} height={16} />
            </Chip>
            <Chip
              icon
              active={view === 'treemap'}
              aria-pressed={view === 'treemap'}
              onClick={() => setView('treemap')}
              aria-label={t('allocation.viewTreemap')}
            >
              <IconGrid width={16} height={16} />
            </Chip>
          </div>
        </div>
      </div>

      <div className="relative h-44">
        {view === 'pie' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            {/* Not "total": this is the assets only, and the net worth shown next to
                it is a different, smaller number.

                It is the sum of the arcs drawn below and not `netWorth.gross`, which is
                the same figure counted over positions rather than over accounts. The two
                differ by the rounding of each account to the cent (a cent, measured on a
                whole portfolio) and, on an account that nets an asset against a debt of
                its own, by the whole of that debt. The centre of a ring has to be the
                total of the ring. */}
            <span className="text-[0.6rem] max-md:text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('allocation.assets')}
            </span>
            <span className="tnum font-display text-base leading-none tracking-tight">
              <Money>{formatEur(grossAssets, { compact: true })}</Money>
            </span>
          </div>
        )}
        <ResponsiveContainer width="100%" height="100%">
          {view === 'pie' ? (
            <PieChart aria-label={t('allocation.title')}>
              <Pie
                data={segments}
                dataKey="value"
                nameKey="label"
                innerRadius={52}
                outerRadius={74}
                paddingAngle={2}
                stroke="none"
                isAnimationActive={false}
                /* recharts hands the group holding the slices a `tabindex="0"` of its
                   own, on top of the one it puts on the `<svg>`: a second stop on the
                   same drawing, announced "group" with no name, since the reader has
                   no way into the slices from it (they carry `tabindex="-1"`). The
                   ring is named on the `<svg>` above, so this one is only a stop to
                   press `Tab` out of. */
                rootTabIndex={-1}
              >
                {segments.map((s) => (
                  <Cell key={s.key} fill={s.color} fillOpacity={dim(s.key)} {...highlight(s.key)} />
                ))}
              </Pie>
              <Tooltip content={<DonutTooltip />} />
            </PieChart>
          ) : (
            /* `segKey`, not `key`: React eats a prop of that name before any content
               element can read it, so every block compared its own name to
               `undefined`, decided it was not the hovered one, and the whole treemap
               greyed out together instead of lighting one block. */
            <Treemap
              data={segments.map((s) => ({ ...s, segKey: s.key, size: s.value }))}
              dataKey="size"
              stroke="var(--surface)"
              isAnimationActive={false}
              content={<TreeCell dim={dim} />}
            >
              <Tooltip content={<DonutTooltip />} />
            </Treemap>
          )}
        </ResponsiveContainer>
      </div>

      {/* Repeated legend, always readable even when blocks are tiny */}
      <ul className="mt-4 space-y-1.5">
        {segments.map((s) => (
          <li
            key={s.key}
            {...highlight(s.key)}
            className={`flex items-center gap-2 rounded px-1 py-0.5 text-sm transition-colors ${
              active === s.key ? 'bg-surface-2' : ''
            }`}
            style={{ opacity: dim(s.key) }}
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
            {/* This card is a narrow column, so the row cannot hold a long class
                name, a share and a full amount at once. The share is what an
                allocation is read for, the amount is abbreviated, and the name
                keeps its full form one hover away (and in the chart tooltip). */}
            <span className="min-w-0 flex-1 truncate text-ink-soft" title={s.label}>
              {s.label}
            </span>
            {/* A minimum, not a width, and that is the whole fix. Both columns hold
                mono figures whose length is not bounded by the class that sizes
                them: `290,3 k €` is 9 glyphs of JetBrains Mono at 14px, some 75px,
                and a fixed 64px box clipped the euro sign clean off at 390px and at
                768px alike. As minima they still line the two columns up down the
                list, which is what the fixed widths were for, and give way to the
                figure when one runs long. The name is the flexible column and
                already truncates with its full form in a `title`, so the row cannot
                grow past the card either way. */}
            <span className="min-w-14 shrink-0 whitespace-nowrap text-right tnum text-ink-faint">
              {formatPercent(s.pct)}
            </span>
            <span className="min-w-16 shrink-0 whitespace-nowrap text-right tnum text-ink">
              <Money>{formatEur(s.value, { compact: true })}</Money>
            </span>
          </li>
        ))}

        {/* An account in the red cannot be an arc, but it is not dropped either:
            it keeps its real amount and its negative share of the assets, below
            the ring's own rows. */}
        {overdrawn.map((s) => (
          <li
            key={s.key}
            title={t('allocation.overdrawnHint')}
            className="flex items-center gap-2 rounded border-t border-line px-1 pb-0.5 pt-1.5 text-sm"
          >
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full border"
              style={{ borderColor: s.color }}
            />
            <span className="min-w-0 flex-1 truncate text-ink-soft" title={s.label}>
              {s.label}
            </span>
            <span className="min-w-14 shrink-0 whitespace-nowrap text-right tnum text-negative">
              {formatPercent(s.pct)}
            </span>
            <span className="min-w-16 shrink-0 whitespace-nowrap text-right tnum text-negative">
              <Money>{formatEur(s.value, { compact: true })}</Money>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

interface CellProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  label?: string;
  pct?: number;
  color?: string;
  root?: unknown;
  /** The one dimming rule, handed down rather than recomputed from `active`. */
  dim?: (key: string) => number;
  payload?: Segment;
}

// Recharts passes node fields at the top level; `dim` comes from our closure element.
function TreeCell(props: CellProps) {
  const { x = 0, y = 0, width = 0, height = 0, dim } = props;
  const seg = props as unknown as Segment & { segKey?: string };
  const show = width > 60 && height > 30;
  const opacity = dim?.(seg.segKey ?? '') ?? 1;
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={4}
        fill={seg.color}
        fillOpacity={opacity}
      />
      {show && (
        // Left under the 12px floor, with the chart axes and for the same reason:
        // these two lines are drawn inside a treemap cell, and `show` above only
        // lets them out at 60 by 30px. The second baseline already sits at y+33 of
        // those 30, so a bigger type step does not overflow a box that can be
        // resized, it overflows the smallest cell the threshold admits. Raising
        // both would mean raising the threshold too, which hides labels rather
        // than enlarging them, and that is a decision about the chart, not about
        // the text floor.
        <>
          <text x={x + 8} y={y + 18} fill="var(--paper)" fontSize={11} fontWeight={600}>
            {seg.label}
          </text>
          <text x={x + 8} y={y + 33} fill="var(--paper)" fontSize={10} opacity={0.85}>
            {props.pct === undefined ? '' : formatPercent(props.pct, 0)}
          </text>
        </>
      )}
    </g>
  );
}
