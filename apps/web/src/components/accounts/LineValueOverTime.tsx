import { useTranslation } from 'react-i18next';
import { Area, AreaChart, ReferenceDot, Tooltip, XAxis, YAxis } from 'recharts';
import {
  AXIS,
  eurAxis,
  eurTooltip,
  IN_FRONT,
  LINE_CURSOR,
  TIME_AXIS,
  timeTicks,
} from '../../lib/chart';
import { formatDate } from '../../lib/preferences';
import { useMonthTick } from '../analytics/chartKit';
import { usePrivacyFormat } from '../../lib/privacy';
import type { PositionDetail } from '../../lib/positions';
import { ChartFrame } from '../ChartFrame';
import { ChartTooltip } from '../ChartTooltip';
import { BY_DATE, seriesData, wholeEur } from '../../lib/chartData';

/**
 * What one line has been worth, with its buys and its sells marked on the curve. The first
 * thing inside a line's panel, which is a reading of the line.
 *
 * No quantity sits beside it, deliberately: the row the panel was opened from prints it
 * under the name of the line, and the form behind that row's pencil carries it too. A
 * number repeated a third time is a number three places can disagree about.
 *
 * `detail` is the answer the panel already asked for, passed in rather than fetched again,
 * and two fields of a lot are read from it: the day, for where the mark goes, and the
 * side, for its colour.
 */
export function LineValueOverTime({
  name,
  detail,
  loading,
}: {
  name: string;
  detail: PositionDetail | null;
  loading: boolean;
}) {
  const { t } = useTranslation('wealth');
  const pf = usePrivacyFormat();
  const formatTick = useMonthTick();

  return (
    <section className="mb-6">
      <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-ink-faint">
        {t('positions.valueOverTime', { name })}
      </h3>
      {loading || !detail ? (
        <p className="text-sm text-ink-faint">{t('loading')}</p>
      ) : detail.history.length < 2 ? (
        <p className="text-sm text-ink-faint">{t('positions.notEnoughHistory')}</p>
      ) : (
        <ChartFrame
          className="h-48"
          name={t('positions.valueOverTime', { name })}
          data={seriesData(detail.history, BY_DATE, [
            {
              name: t('positions.tooltipValue'),
              value: (p) => p.value,
              format: wholeEur,
              relative: true,
            },
          ])}
        >
          <AreaChart data={detail.history} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <defs>
              <linearGradient id="line-value" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis
              {...TIME_AXIS}
              {...AXIS}
              ticks={timeTicks(detail.history)}
              minTickGap={32}
              tickFormatter={formatTick}
            />
            <YAxis {...eurAxis(pf)} />
            <Tooltip
              isAnimationActive={false}
              cursor={LINE_CURSOR}
              content={<ChartTooltip />}
              labelFormatter={(label) => formatDate(Number(label))}
              formatter={eurTooltip(t('positions.tooltipValue'))}
            />
            <Area
              type="monotone"
              dataKey="value"
              stroke="var(--brand)"
              strokeWidth={2}
              fill="url(#line-value)"
            />
            {/* Buy and sell orders, snapped to the nearest point on the curve. */}
            {detail.lots.map((l, i) => {
              const t0 = new Date(l.date).getTime();
              const near = detail.history.reduce((a, b) =>
                Math.abs(new Date(b.date).getTime() - t0) <
                Math.abs(new Date(a.date).getTime() - t0)
                  ? b
                  : a,
              );
              return (
                <ReferenceDot
                  key={`${l.date}-${i}`}
                  x={Date.parse(near.date)}
                  y={near.value}
                  r={3}
                  fill={l.type === 'sell' ? 'var(--negative)' : 'var(--brand)'}
                  stroke="var(--surface)"
                  strokeWidth={1.5}
                  {...IN_FRONT}
                />
              );
            })}
          </AreaChart>
        </ChartFrame>
      )}
    </section>
  );
}
