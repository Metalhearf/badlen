import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, ComposedChart, Line, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS, eurAxis } from '../../lib/chart';
import { Card, DecimalInput } from '../../components/ui';
import { InfoDot } from '../../components/HoverCard';
import { chartNumber, formatEur, formatNumber } from '../../lib/format';
import { usePrivacyFormat } from '../../lib/privacy';
import {
  ChartMarkers,
  MarkersFilter,
  MarkersToggle,
  MarkerTrack,
  useChartMarkers,
} from '../../components/timeline/ChartMarkers';
import { ChartFrame } from '../../components/ChartFrame';
import { ChartTooltip } from '../../components/ChartTooltip';
import { formatThreshold, PROJECTION_HORIZON_YEARS, type Milestone } from './milestone';

/** One year of the forward curve: the central line and the two dashed ones around it. */
export interface ProjectedYear {
  year: number;
  value: number;
  low: number;
  high: number;
}

/**
 * The forward curve, and the band the legend calls "±2 %".
 *
 * The three lines are the same model the ladder dates its rungs with, today's net worth
 * compounded at a constant annual rate, no new contribution, run at the chosen rate and
 * at two points either side of it.
 *
 * **Either side, and that is the fix this function exists for.** The prudent rate used to
 * be `max(rate - 2, 0)` while the optimistic one was left alone, so the band was ±2 only
 * above 2 %/year. At 1 % it was +2/-1. At any negative rate it was worse than lopsided: at
 * -3 %, prudent was clamped to 0 % and drew a flat line *above* both the central line
 * falling at -3 and the optimistic one falling at -1. The three scenarios came out in the
 * reverse of their names, on a field that accepts -100. What has to stay non-negative is
 * the growth *factor* and not the rate, a factor below zero would flip the sign of the
 * whole portfolio every year, so that is what is held at zero, and it only ever binds
 * below -98 %/year where every line is a portfolio wiped out anyway.
 */
export function projectionCurve(latestNet: number, rate: number, target: number): ProjectedYear[] {
  if (latestNet <= 0) return [];
  const startYear = new Date().getFullYear();
  const factor = (r: number) => Math.max(1 + r / 100, 0);
  const g = factor(rate);
  const gLow = factor(rate - 2);
  const gHigh = factor(rate + 2);
  let horizon = 30;
  if (rate > 0 && target > latestNet) {
    // The same horizon the ladder below refuses to date past: one number, so the chart
    // and the rungs under it cannot disagree about how far ahead this page looks.
    horizon = Math.min(
      PROJECTION_HORIZON_YEARS,
      Math.ceil(Math.log(target / latestNet) / Math.log(g)) + 2,
    );
  }
  return Array.from({ length: horizon + 1 }, (_, y) => ({
    year: startYear + y,
    value: Math.round(latestNet * g ** y),
    low: Math.round(latestNet * gLow ** y),
    high: Math.round(latestNet * gHigh ** y),
  }));
}

/**
 * Forward projection of net worth: compound the latest value at the chosen annual rate
 * (mid), plus a prudent (rate-2) and optimistic (rate+2) band. The mid line is the model
 * the ladder dates its rungs with, and the rungs the curve reaches are drawn across it.
 *
 * The growth field sits here, in the header of the card its three lines are drawn from.
 * It used to sit in the ladder below, where it moved nothing a reader could see: the rungs
 * and their shares are Insee's and the rate does not touch them, and even the colour of
 * the rail is rate-independent (see `legShare`). What the rate does move is this curve,
 * and the dates under the unreached rungs. So the setting is beside its loudest effect,
 * and the quiet one is named under it.
 */
export function ForwardCurveCard({
  latestNet,
  rate,
  onRateChange,
  milestones,
}: {
  latestNet: number;
  rate: number;
  onRateChange: (next: number) => void;
  milestones: Milestone[];
}) {
  const { t } = useTranslation('analytics');
  const { t: tTimeline } = useTranslation('timeline');
  const pf = usePrivacyFormat();
  const projection = useMemo(
    () =>
      projectionCurve(
        latestNet,
        rate,
        milestones[milestones.length - 1]?.threshold ?? latestNet * 4,
      ),
    [latestNet, rate, milestones],
  );
  const markers = useChartMarkers();
  // The central curve at that date, read between the two yearly points either side of it.
  const reading = (time: number) => {
    const at = (time - Date.now()) / (365.25 * 86_400_000);
    const lo = projection[Math.floor(at)];
    const hi = projection[Math.floor(at) + 1];
    if (!lo || !hi) return null;
    const value = lo.value + (hi.value - lo.value) * (at - Math.floor(at));
    return tTimeline('markers.projected', {
      value: formatEur(value, { decimals: 0 }),
      rate: formatNumber(rate),
    });
  };
  const endVal = projection.length ? projection[projection.length - 1]!.value : 0;
  const refLines = milestones.filter((m) => m.threshold > latestNet && m.threshold <= endVal);

  if (projection.length <= 1) return null;

  return (
    <Card className="animate-rise">
      {/* Composed rather than a `SectionTitle`, which carries a heading and a few words
          of aside and not a control. The ladder below builds its own header the same way,
          so the two cards of this page keep one shape. */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-1.5">
          <h2 className="font-display text-lg tracking-tight">{t('projections.curveTitle')}</h2>
          <InfoDot title={t('projections.curveTitle')} text={t('projections.curveInfo')} />
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <MarkersToggle m={markers} id="pj-markers" />
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            {t('projections.growth')}
            <DecimalInput
              value={rate}
              onValue={(v) => onRateChange(v ?? 0)}
              className="w-20 rounded-[var(--radius-sm)] border bg-surface px-2.5 py-1.5 text-right text-sm tnum text-ink pointer-coarse:min-h-9"
            />
            <span>{t('projections.perYear')}</span>
          </label>
          {/* Said under the field rather than under the dates it moves: a reader learns
              what a setting reaches while they are setting it, and the ladder is a
              scroll away. It is the one effect of this rate that is off this card. */}
          <p className="text-xs text-ink-faint">{t('projections.growthAlsoDates')}</p>
        </div>
      </div>
      <MarkersFilter m={markers} id="pj-markers" />
      <ChartFrame className="h-72" name={t('projections.curveTitle')}>
        <ComposedChart data={projection} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <defs>
            <linearGradient id="pj" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--brand)" stopOpacity={0.03} />
            </linearGradient>
          </defs>
          <XAxis dataKey="year" {...AXIS} minTickGap={32} />
          <YAxis {...eurAxis(pf, 52)} />
          <Tooltip
            isAnimationActive={false}
            content={<ChartTooltip />}
            formatter={(v, name) => [formatEur(chartNumber(v)), name]}
            labelFormatter={(l) => String(chartNumber(l))}
          />
          {refLines.map((m) => (
            <ReferenceLine
              key={m.threshold}
              y={m.threshold}
              stroke="var(--line-strong)"
              strokeDasharray="3 3"
              label={{
                value: pf.amount(formatThreshold(m.threshold)),
                position: 'insideTopRight',
                fill: 'var(--ink-faint)',
                fontSize: 10,
              }}
            />
          ))}
          <Area
            type="monotone"
            dataKey="value"
            name={t('projections.scenarioMid')}
            stroke="var(--brand)"
            strokeWidth={2}
            fill="url(#pj)"
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="high"
            name={t('projections.scenarioHigh')}
            stroke="var(--ink-faint)"
            strokeWidth={1.5}
            strokeDasharray="4 3"
            dot={false}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="low"
            name={t('projections.scenarioLow')}
            stroke="var(--ink-faint)"
            strokeWidth={1.5}
            strokeDasharray="4 3"
            dot={false}
            isAnimationActive={false}
          />
          <ChartMarkers m={markers} axis="year" reading={reading} />
        </ComposedChart>
      </ChartFrame>
      <MarkerTrack m={markers} />
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-soft">
        <li className="flex items-center gap-2">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ background: 'var(--brand)' }}
          />
          <span>
            {t('projections.scenarioMid')} ({formatNumber(rate, { maxDecimals: 2 })}&#8239;%)
          </span>
        </li>
        <li className="flex items-center gap-2">
          <span className="h-0.5 w-4 shrink-0" style={{ background: 'var(--ink-faint)' }} />
          <span>{t('projections.scenarioBand')}</span>
        </li>
      </ul>
      <p className="mt-3 text-xs text-ink-faint">{t('projections.curveNote')}</p>
    </Card>
  );
}
