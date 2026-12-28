import { useTranslation } from 'react-i18next';
import { Area, AreaChart, CartesianGrid, ReferenceDot, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, SectionTitle } from '../../components/ui';
import { ChartFrame } from '../../components/ChartFrame';
import { Row, TooltipShell, oneDecimal } from '../../components/analytics/chartKit';
import { AXIS, GRID, IN_FRONT, timeTicks } from '../../lib/chart';
import { formatDate } from '../../lib/preferences';
import { MONTH_AXIS } from './monthAxis';
import { BY_DATE, seriesData } from '../../lib/chartData';

interface DrawdownPoint {
  date: string;
  // Null on a point with no positive running peak to be below: a share of nothing is
  // not zero, and the gap in the area is the honest drawing of it.
  dd: number | null;
}

/**
 * A drawdown figure, or a dash where there is none. Null is not zero here: a book whose
 * running peak has never been positive has no fall to express as a share of it, and a
 * 0,0 % would read as sitting on its high.
 */
function ddPct(value: number | null): string {
  return value === null ? '—' : `${oneDecimal(value)}\u00a0%`;
}

/** Round ticks from 0 down past the deepest fall, five steps at most. */
export function drawdownTicks(deepest: number): number[] {
  const step = [5, 10, 20, 25].find((s) => deepest >= -5 * s) ?? 25;
  const floor = Math.min(-step, Math.floor(deepest / step) * step);
  return Array.from({ length: -floor / step + 1 }, (_, i) => floor + i * step);
}

export function DrawdownCard({
  drawdown,
  formatTick,
}: {
  drawdown: { current: number | null; max: number | null; series: DrawdownPoint[] };
  formatTick: (v: number) => string;
}) {
  const { t } = useTranslation('analytics');
  // Deepest point of the drawdown series, marked on the chart. Only the points that
  // carry a ratio: a book still under its first peak has none, and the dot would be
  // planted on a month with nothing to say.
  const measured = drawdown.series.filter(
    (p): p is DrawdownPoint & { dd: number } => p.dd !== null,
  );
  const trough = measured.length ? measured.reduce((a, b) => (b.dd < a.dd ? b : a)) : null;
  const ticks = drawdownTicks(trough?.dd ?? 0);
  return (
    <Card className="animate-rise">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SectionTitle title={t('evolution.drawdown.title')} info={t('evolution.drawdown.info')} />
        <div className="flex items-center gap-4 text-sm">
          <span className="text-ink-soft">
            {t('evolution.drawdown.current')}{' '}
            <span className="tnum font-medium text-negative">{ddPct(drawdown.current)}</span>
          </span>
          <span className="text-ink-soft">
            {t('evolution.drawdown.max')}{' '}
            <span className="tnum font-medium text-negative">{ddPct(drawdown.max)}</span>
          </span>
        </div>
      </div>
      <ChartFrame
        className="h-64"
        name={t('evolution.drawdown.title')}
        data={seriesData(drawdown.series, BY_DATE, [
          { name: t('evolution.drawdown.label'), value: (p) => p.dd, format: ddPct },
        ])}
      >
        <AreaChart data={drawdown.series} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <defs>
            <linearGradient id="ev-dd" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--negative)" stopOpacity={0.05} />
              <stop offset="100%" stopColor="var(--negative)" stopOpacity={0.32} />
            </linearGradient>
          </defs>
          <CartesianGrid {...GRID} />
          <XAxis {...MONTH_AXIS} ticks={timeTicks(drawdown.series)} tickFormatter={formatTick} />
          <YAxis
            width={44}
            domain={[ticks[0]!, 0]}
            ticks={ticks}
            {...AXIS}
            // Non-breaking, like the two figures in the header above: recharts hands the
            // axis width to the label as a wrap width, and 44 px is narrow enough that a
            // plain space broke "-28 %" over two lines.
            tickFormatter={(v: number) => `${Math.round(v)}\u00a0%`}
          />
          <Tooltip isAnimationActive={false} content={<DrawdownTooltip />} />
          <Area
            type="monotone"
            dataKey="dd"
            stroke="var(--negative)"
            strokeWidth={2}
            fill="url(#ev-dd)"
            isAnimationActive={false}
          />
          {trough && (
            <ReferenceDot
              x={Date.parse(trough.date)}
              y={trough.dd}
              r={4}
              fill="var(--negative)"
              stroke="var(--surface)"
              strokeWidth={2}
              {...IN_FRONT}
              // Above the dot, not below it: the trough is the lowest point of the series
              // and the domain can start there, so the dot may sit on the floor of the plot and
              // a label under it landed in the band the x-axis writes into, swallowing a
              // tick whole. Above the dot it sits on the deep end of the area gradient
              // instead, where a terracotta figure on a terracotta wash drops under
              // 4.5:1, which is why it is drawn in ink.
              label={{
                value: `${oneDecimal(trough.dd)}\u00a0%`,
                position: 'top',
                // And nudged clear of the spike itself: the trough of a drawdown is the
                // point of a V, so anything centred over the dot gets a stroke through it.
                dx: 26,
                fill: 'var(--ink)',
                fontSize: 11,
              }}
            />
          )}
        </AreaChart>
      </ChartFrame>
      <p className="mt-3 text-xs text-ink-faint">{t('evolution.drawdown.note')}</p>
    </Card>
  );
}

function DrawdownTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload: DrawdownPoint }>;
  label?: string;
}) {
  const { t } = useTranslation('analytics');
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <TooltipShell title={formatDate(Number(label))}>
      <Row color="var(--negative)" label={t('evolution.drawdown.label')} value={ddPct(p.dd)} />
    </TooltipShell>
  );
}
