import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip, Treemap } from 'recharts';
import { ACCOUNT_CATEGORY, type AccountType, type AssetClass } from '@badlen/shared';
import { Card, Select } from './ui';
import { IconPie, IconGrid } from './icons';
import { formatEur, formatPercent } from '../lib/format';
import { Money } from '../lib/privacy';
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

function buildSegments(accounts: AllocAccount[], group: Grouping): Segment[] {
  const live = accounts.filter((a) => Number(a.valueEur) > 0);
  const total = live.reduce((s, a) => s + Number(a.valueEur), 0) || 1;

  if (group === 'actif') {
    return live
      .map((a, i) => ({
        key: a.id,
        label: a.name,
        value: Number(a.valueEur),
        pct: (Number(a.valueEur) / total) * 100,
        color: PALETTE[i % PALETTE.length]!,
      }))
      .sort((x, y) => y.value - x.value);
  }

  const map = new Map<string, number>();
  for (const a of live) {
    const key =
      group === 'type' ? (ACCOUNT_CATEGORY[a.type as AccountType] ?? 'autre') : a.assetClass;
    map.set(key, (map.get(key) ?? 0) + Number(a.valueEur));
  }
  return [...map.entries()]
    .map(([key, value]) => ({
      key,
      label: group === 'type' ? categoryLabel(key) : assetClassLabel(key),
      value,
      pct: (value / total) * 100,
      color:
        group === 'type'
          ? (CATEGORY_COLOR[key] ?? 'var(--c-other)')
          : ASSET_CLASS_COLOR[key as AssetClass],
    }))
    .sort((x, y) => y.value - x.value);
}

export function AllocationCard({
  accounts,
  className,
}: {
  accounts: AllocAccount[];
  className?: string;
}) {
  const { t } = useTranslation('wealth');
  const [group, setGroup] = useState<Grouping>('classe');
  const [view, setView] = useState<'pie' | 'treemap'>('pie');
  const [active, setActive] = useState<string | null>(null);

  const segments = useMemo(() => buildSegments(accounts, group), [accounts, group]);
  const dim = (key: string) => (active && active !== key ? 0.3 : 1);

  return (
    <Card className={`animate-rise ${className ?? ''}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-lg tracking-tight">{t('allocation.title')}</h3>
        <div className="flex items-center gap-2">
          <Select
            value={group}
            onChange={setGroup}
            options={(Object.keys(GROUP_LABEL_KEY) as Grouping[]).map((g) => ({
              value: g,
              label: t(GROUP_LABEL_KEY[g]),
            }))}
          />
          <div className="flex gap-1 rounded-[var(--radius-sm)] border border-line p-0.5">
            <button
              onClick={() => setView('pie')}
              aria-label={t('allocation.viewPie')}
              className={`rounded p-1.5 ${view === 'pie' ? 'bg-surface-2 text-ink' : 'text-ink-faint'}`}
            >
              <IconPie width={16} height={16} />
            </button>
            <button
              onClick={() => setView('treemap')}
              aria-label={t('allocation.viewTreemap')}
              className={`rounded p-1.5 ${view === 'treemap' ? 'bg-surface-2 text-ink' : 'text-ink-faint'}`}
            >
              <IconGrid width={16} height={16} />
            </button>
          </div>
        </div>
      </div>

      <div className="relative h-44">
        {view === 'pie' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[0.6rem] font-medium uppercase tracking-wider text-ink-faint">
              {t('allocation.total')}
            </span>
            <span className="tnum font-display text-base leading-none tracking-tight">
              <Money>
                {formatEur(
                  segments.reduce((s, x) => s + x.value, 0),
                  { compact: true },
                )}
              </Money>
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
            <span className="w-14 shrink-0 whitespace-nowrap text-right tnum text-ink-faint">
              {formatPercent(s.pct)}
            </span>
            <span className="w-16 shrink-0 whitespace-nowrap text-right tnum text-ink">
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
        <>
          <text x={x + 8} y={y + 18} fill="var(--paper)" fontSize={11} fontWeight={600}>
            {seg.label}
          </text>
          <text x={x + 8} y={y + 33} fill="var(--paper)" fontSize={10} opacity={0.85}>
            {seg.pct?.toFixed(0)} %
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
        <Money>{formatEur(s.value)}</Money> · {s.pct.toFixed(1)} %
      </p>
    </div>
  );
}
