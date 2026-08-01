import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, AreaChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TimeWindow } from '@badlen/shared';
import { Card, Select } from './ui';
import { OutageDot, OutageLegendItem, hasOutagePoint, outageDash, outageSplit } from './OutageMark';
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
  /**
   * `incomplete` says the point was taken while at least one line had no price, so its
   * figure is understated for good. The curve draws such a point apart instead of
   * letting the dip it leaves read as a fall that happened.
   */
  chartData: { date: string; value: number; incomplete: boolean }[];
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
  // The dashed overlay is a second key on the same rows: `outageValue` carries a
  // figure only around the points that were taken on an incomplete valuation.
  const rows = useMemo(() => outageSplit(chartData, (p) => p.value), [chartData]);
  const marked = hasOutagePoint(chartData);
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
          <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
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
              dot={showDots && rows.length < 3 ? { r: 3, fill: 'var(--brand)' } : false}
            />
            {/* Laid over the filled band rather than cutting it: an area cannot be
                split the way a line can, so the stretches that touch a point taken
                during an outage are redrawn dashed on top, with a hollow ring on the
                point itself. Shape and stroke, never a hue. */}
            <Line
              type="monotone"
              dataKey="outageValue"
              stroke="var(--ink)"
              strokeWidth={2}
              strokeDasharray={outageDash}
              dot={<OutageDot stroke="var(--ink)" />}
              activeDot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {/* Only when the curve carries a mark, and right under it, because that is what
          it explains. A legend for something nobody can see is noise. */}
      {marked && (
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ink-soft">
          <OutageLegendItem color="var(--ink)" />
        </ul>
      )}
    </Card>
  );
}
