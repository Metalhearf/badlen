import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TimeWindow } from '@badlen/shared';
import { Card, Select } from './ui';
import { IconCaretUp } from './icons';
import { TOOLTIP_STYLE } from '../lib/chart';
import { chartNumber, formatEur, formatPercent, signClass } from '../lib/format';
import { Money, usePrivacyFormat } from '../lib/privacy';
import { dateLocale, readDateFormat, formatDate } from '../lib/prefs';

// Shared net-worth card: net/gross Select + variation pill + area chart.
// The right-side header controls (category filter, window chips, ...) differ
// per page and are passed in via `controls`; `note` is an optional message
// rendered between the pill and the chart.
export function NetWorthChartCard({
  mode,
  onModeChange,
  netWorthValue,
  changeAbs,
  changePct,
  window,
  chartData,
  gradientId,
  chartHeightClass,
  showDots = false,
  controls,
  note,
  className,
}: {
  mode: 'net' | 'gross';
  onModeChange: (m: 'net' | 'gross') => void;
  netWorthValue: string;
  changeAbs: number;
  changePct: number;
  window: TimeWindow;
  chartData: { date: string; value: number }[];
  gradientId: string;
  chartHeightClass: string;
  showDots?: boolean;
  controls?: ReactNode;
  note?: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation('wealth');
  const pf = usePrivacyFormat();
  const dateFmt = readDateFormat();
  // Compact ticks: day + month for the local format, otherwise the preferred format.
  const formatTick = (v: string) =>
    dateFmt === 'locale'
      ? new Intl.DateTimeFormat(dateLocale(), { day: '2-digit', month: 'short' }).format(
          new Date(v),
        )
      : formatDate(v, dateFmt);

  return (
    <Card className={`animate-rise ${className ?? ''}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <Select
          value={mode}
          onChange={onModeChange}
          options={[
            { value: 'net', label: t('netWorth.net') },
            { value: 'gross', label: t('netWorth.gross') },
          ]}
          buttonClassName="inline-flex items-center gap-1.5 font-display text-lg tracking-tight text-ink"
        />
        {controls}
      </div>

      <p className="tnum font-display text-5xl tracking-tight">
        <Money>{formatEur(netWorthValue)}</Money>
      </p>
      <div className="mt-2 flex items-center gap-2.5 text-sm">
        <span className={`tnum font-medium ${signClass(changeAbs)}`}>
          {changeAbs >= 0 ? '+' : ''}
          <Money>{formatEur(changeAbs)}</Money>
        </span>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tnum ${
            changePct >= 0 ? 'bg-positive/10 text-positive' : 'bg-negative/10 text-negative'
          }`}
        >
          <IconCaretUp className={changePct >= 0 ? '' : 'rotate-180'} />
          {formatPercent(Math.abs(changePct), 2)}
        </span>
        <span className="text-ink-faint">
          {window === 'all' ? t('netWorth.variationSinceStart') : t('netWorth.variationOverPeriod')}
        </span>
      </div>

      {note}

      <div className={`mt-4 ${chartHeightClass}`}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
              minTickGap={40}
              tickFormatter={formatTick}
            />
            <YAxis
              width={48}
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
              tickFormatter={(v: number) => pf.axis(formatEur(v, { compact: true }))}
            />
            <Tooltip
              cursor={{ stroke: 'var(--line-strong)' }}
              contentStyle={TOOLTIP_STYLE}
              labelFormatter={(label) => formatDate(String(label))}
              formatter={(v) => [pf.amount(formatEur(chartNumber(v))), t('netWorth.tooltipLabel')]}
            />
            <Area
              type="monotone"
              dataKey="value"
              stroke="var(--brand)"
              strokeWidth={2}
              fill={`url(#${gradientId})`}
              dot={showDots && chartData.length < 3 ? { r: 3, fill: 'var(--brand)' } : false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
