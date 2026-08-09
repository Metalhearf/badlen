import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, AreaChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TimeWindow } from '@badlen/shared';
import { Card, Chip, Select } from './ui';
import { OutageDot, OutageLegendItem, hasOutagePoint, outageDash, outageSplit } from './OutageMark';
import { IconCaretUp, IconChartArea, IconLineChart } from './icons';
import { PrivacyToggleButton } from './PrivacyToggle';
import { NetWorthStack, type StackPoint } from './NetWorthStack';
import { TOOLTIP_STYLE } from '../lib/chart';
import { chartNumber, formatEur, formatPercent, signClass } from '../lib/format';
import { Money, MoneyText, usePrivacyFormat } from '../lib/privacy';
import { dateLocale, readDateFormat, formatDate } from '../lib/prefs';
import { usePersistentState } from '../lib/usePersistentState';

/**
 * Which of the two readings of the curve the reader last chose, kept where the
 * window preference is kept: the period selector beside it survives a reload, and a
 * control that forgets what it was set to teaches the reader to set it again every
 * time rather than to trust it.
 */
export const PREF_NW_VIEW_KEY = 'badlen:pref:netWorthView';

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
  changeContributions = 0,
  window,
  chartData,
  stackCategories,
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
  /** The gain: what the value did over the window, less the two figures below. */
  changeAbs: number;
  changePct: number;
  /**
   * What the reader themselves paid in over the window (negative when they took
   * money out), already excluded from the two figures above. Named under them when
   * there is one, because the pair is not the pair the reader saw yesterday and a
   * number that changes without saying why is a number that stops being believed.
   */
  changeContributions?: number;
  window: TimeWindow;
  /**
   * `incomplete` says the point was taken while at least one line had no price, so its
   * figure is understated for good. The curve draws such a point apart instead of
   * letting the dip it leaves read as a fall that happened.
   */
  chartData: { date: string; value: number; incomplete: boolean; byCat?: Record<string, number> }[];
  /**
   * The asset categories the drawn points can be taken apart into, in the order the
   * API lists them. Null or shorter than two means there is nothing to decompose (a
   * curve already filtered to one category, a history with a single kind of account),
   * and the second reading is not offered rather than offered and empty.
   */
  stackCategories?: string[] | null;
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
  const [view, setView] = usePersistentState<'line' | 'stack'>(PREF_NW_VIEW_KEY, 'line');
  // Two conditions, not one: the reader has asked for the composition, and the answer
  // on screen has one to give. A stored preference outlives the data it was set on, so
  // it is read as a wish rather than as a fact about the current curve.
  const decomposable = !!stackCategories && stackCategories.length > 1;
  const stacked = view === 'stack' && decomposable;
  // The dashed overlay is a second key on the same rows: `outageValue` carries a
  // figure only around the points that were taken on an incomplete valuation.
  const rows = useMemo(() => outageSplit(chartData, (p) => p.value), [chartData]);
  const marked = hasOutagePoint(chartData);
  const stackPoints = useMemo<StackPoint[]>(
    () => chartData.map((p) => ({ ...p, byCat: p.byCat ?? {} })),
    [chartData],
  );
  const latestGross = useMemo(() => {
    const last = chartData[chartData.length - 1]?.byCat ?? {};
    return Object.values(last).reduce((acc, v) => acc + v, 0);
  }, [chartData]);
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
        {/* One wrapping row for every control of this header, the page's own included,
            rather than a row of its own per control. On a phone the window chips take
            the full width and push whatever follows onto another line, so a toggle in
            a box of its own would cost a third 44px row before the reader reaches the
            figure; sharing the row lets it sit beside the category filter instead. */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Left of whatever the page adds, and left of the window chips, because
              this is the only control that changes what the drawing *is* rather than
              which stretch of it is on screen. Hidden outright when the curve cannot
              be taken apart: a control that would do nothing is worse than none. */}
          {decomposable && <ViewToggle view={view} onChange={setView} />}
          {controls}
        </div>
      </div>

      {/* The figure, and right of its euro sign the second way to mask it (the first is
          in the user menu; both drive the one stored preference). The amount is stacked
          in a one-cell grid with an invisible copy of itself, so the cell is always as
          wide as the widest of the two states and the mask neither shrinks the figure
          nor drags the button leftwards under the reader's cursor. */}
      {/* One step down below `sm`. A six-figure amount already measured 330px against
          the 316px a 390px-wide phone leaves inside this card, so it spilled past the
          card's edge before anything was put beside it; at 2.25rem it fits with the
          button and room to spare. `truncate` is the backstop for the amount that
          outgrows even that, so a very large number clips instead of escaping. */}
      <p className="flex items-center gap-2 tnum font-display text-4xl tracking-tight sm:text-5xl">
        <span className="grid min-w-0">
          <span aria-hidden className="invisible col-start-1 row-start-1 truncate">
            {formatEur(netWorthValue)}
          </span>
          <span className="col-start-1 row-start-1 truncate">
            <Money>{formatEur(netWorthValue)}</Money>
          </span>
        </span>
        <PrivacyToggleButton />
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

      {/* Whole euros: the amount is named inside a sentence, where cents are noise. */}
      {changeContributions !== 0 && (
        <p className="mt-1.5 text-xs text-ink-soft">
          <MoneyText>
            {t(changeContributions > 0 ? 'netWorth.exDeposits' : 'netWorth.exWithdrawals', {
              amount: formatEur(Math.abs(changeContributions), { decimals: 0 }),
            })}
          </MoneyText>
        </p>
      )}

      {note}

      {stacked ? (
        <div className="mt-4">
          <NetWorthStack
            points={stackPoints}
            categories={stackCategories!}
            gradientId={`${gradientId}-stack`}
            chartHeightClass={chartHeightClass}
            formatTick={formatTick}
            net={mode === 'net'}
            latestGross={latestGross}
          />
        </div>
      ) : (
        <>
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
                  formatter={(v) => [
                    pf.amount(formatEur(chartNumber(v))),
                    t('netWorth.tooltipLabel'),
                  ]}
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
        </>
      )}
    </Card>
  );
}

/**
 * The two readings of one curve: the wealth as a line, and the wealth as the stack
 * of asset categories that makes it up.
 *
 * A pair of pressed buttons rather than a switch, because neither reading is the
 * "on" state of the other: both are the same figure, drawn to answer a different
 * question. Each is 44px square at every width, chips or not: this one is meant for
 * a thumb on the same phone where the seven window chips have to share a row, and it
 * is two buttons, not seven.
 */
function ViewToggle({
  view,
  onChange,
}: {
  view: 'line' | 'stack';
  onChange: (v: 'line' | 'stack') => void;
}) {
  const { t } = useTranslation('wealth');
  const options = [
    { value: 'line' as const, label: t('netWorth.view.line'), Icon: IconLineChart },
    { value: 'stack' as const, label: t('netWorth.view.stack'), Icon: IconChartArea },
  ];
  return (
    <div
      className="flex gap-1 rounded-full border border-line bg-surface p-1"
      role="group"
      aria-label={t('netWorth.view.label')}
    >
      {options.map(({ value, label, Icon }) => (
        <Chip
          key={value}
          active={view === value}
          onClick={() => onChange(value)}
          aria-pressed={view === value}
          aria-label={label}
          title={label}
          className="min-h-11 min-w-11"
        >
          <Icon aria-hidden />
        </Chip>
      ))}
    </div>
  );
}
