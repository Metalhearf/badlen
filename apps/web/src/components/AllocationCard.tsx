import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip, Treemap } from 'recharts';
import {
  ACCOUNT_CATEGORY,
  isLiabilityAccount,
  splitAllocation,
  type AccountType,
  type AssetClass,
} from '@badlen/shared';
import { Card, Select } from './ui';
import { IconPie, IconGrid } from './icons';
import { formatEur, formatPercent } from '../lib/format';
import { Money, usePrivacyFormat } from '../lib/privacy';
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
 * same call the API makes to build the allocation it serves. This card used to
 * carry its own second implementation, which dropped every non-positive account
 * and divided by the remainder, so an overdrawn account vanished and the ring
 * announced a total the API disagreed with by the amount of the overdraft.
 */
function buildSegments(
  accounts: AllocAccount[],
  group: Grouping,
): { grossAssets: number; segments: Segment[]; overdrawn: Segment[] } {
  const keyOf = (a: AllocAccount) => {
    if (group === 'actif') return a.id;
    return group === 'type' ? (ACCOUNT_CATEGORY[a.type as AccountType] ?? 'autre') : a.assetClass;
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
  const decorate = (
    shares: { key: string; valueEur: string; pct: number }[],
    color: (key: string, index: number) => string,
  ): Segment[] =>
    shares.map((s, i) => ({
      key: s.key,
      label: label(s.key),
      value: Number(s.valueEur),
      pct: s.pct,
      color: color(s.key, i),
    }));

  return {
    grossAssets: Number(split.grossAssets),
    segments: decorate(split.assets, (key, i) => {
      if (group === 'actif') return PALETTE[i % PALETTE.length]!;
      return group === 'type'
        ? (CATEGORY_COLOR[key] ?? 'var(--c-other)')
        : ASSET_CLASS_COLOR[key as AssetClass];
    }),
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
  const [active, setActive] = useState<string | null>(null);

  const { grossAssets, segments, overdrawn } = useMemo(
    () => buildSegments(accounts, group),
    [accounts, group],
  );
  const dim = (key: string) => (active && active !== key ? 0.3 : 1);
  // The gap the ring does not show: everything net worth deducts from the assets.
  const gap = netWorth ? Number(netWorth.gross) - Number(netWorth.net) : 0;

  return (
    <Card className={`animate-rise ${className ?? ''}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg tracking-tight">{t('allocation.title')}</h2>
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
              targets on Synthèse. Same 44px floor as the rest of the shell, under
              the phone breakpoint only, so the pair keeps its compact look beside
              the grouping select wherever a pointer is the tool. */}
          <div className="flex gap-1 rounded-[var(--radius-sm)] border border-line p-0.5">
            <button
              onClick={() => setView('pie')}
              aria-label={t('allocation.viewPie')}
              className={`inline-flex items-center justify-center rounded p-1.5 max-md:min-h-11 max-md:min-w-11 ${view === 'pie' ? 'bg-surface-2 text-ink' : 'text-ink-faint'}`}
            >
              <IconPie width={16} height={16} />
            </button>
            <button
              onClick={() => setView('treemap')}
              aria-label={t('allocation.viewTreemap')}
              className={`inline-flex items-center justify-center rounded p-1.5 max-md:min-h-11 max-md:min-w-11 ${view === 'treemap' ? 'bg-surface-2 text-ink' : 'text-ink-faint'}`}
            >
              <IconGrid width={16} height={16} />
            </button>
          </div>
        </div>
      </div>

      <div className="relative h-44">
        {view === 'pie' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            {/* Not "total": this is the assets only, and the net worth shown next to
                it is a different, smaller number. */}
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
            <PieChart>
              <Pie
                data={segments}
                dataKey="value"
                nameKey="label"
                innerRadius={52}
                outerRadius={74}
                paddingAngle={2}
                stroke="none"
                isAnimationActive={false}
              >
                {segments.map((s) => (
                  <Cell
                    key={s.key}
                    fill={s.color}
                    fillOpacity={dim(s.key)}
                    onMouseEnter={() => setActive(s.key)}
                    onMouseLeave={() => setActive(null)}
                  />
                ))}
              </Pie>
              <Tooltip content={<SegTooltip />} />
            </PieChart>
          ) : (
            <Treemap
              data={segments.map((s) => ({ ...s, size: s.value }))}
              dataKey="size"
              stroke="var(--surface)"
              isAnimationActive={false}
              content={<TreeCell active={active} />}
            >
              <Tooltip content={<SegTooltip />} />
            </Treemap>
          )}
        </ResponsiveContainer>
      </div>

      {/* Repeated legend, always readable even when blocks are tiny */}
      <ul className="mt-4 space-y-1.5">
        {segments.map((s) => (
          <li
            key={s.key}
            onMouseEnter={() => setActive(s.key)}
            onMouseLeave={() => setActive(null)}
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

      {/* Names the gap with the net worth shown beside this card, and its amount,
          which is the question the ring raises and used to leave unanswered. */}
      {gap > 0 && (
        <p className="mt-3 text-xs leading-snug text-ink-faint">
          {t('allocation.gapNote', { amount: pf.amount(formatEur(gap, { decimals: 0 })) })}
        </p>
      )}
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
  active?: string | null;
  payload?: Segment;
}

// Recharts passes node fields at the top level; `active` comes from our closure element.
function TreeCell(props: CellProps) {
  const { x = 0, y = 0, width = 0, height = 0, active } = props;
  const seg = props as unknown as Segment & { key?: string };
  const key = seg.key ?? '';
  const show = width > 60 && height > 30;
  const opacity = active && active !== key ? 0.3 : 1;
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

function SegTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: Segment }>;
}) {
  if (!active || !payload?.length) return null;
  const s = payload[0]!.payload;
  return (
    <div className="rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]">
      <p className="font-medium text-ink">{s.label}</p>
      <p className="tnum text-ink-soft">
        <Money>{formatEur(s.value)}</Money> · {formatPercent(s.pct)}
      </p>
    </div>
  );
}
