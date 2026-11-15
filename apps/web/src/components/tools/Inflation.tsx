import { useMemo } from 'react';
import { INFLATION_PCT } from '@badlen/shared';
import { useTranslation } from 'react-i18next';
import { Area, ComposedChart, Line, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS, EUR_TICK } from '../../lib/chart';
import { chartNumber, formatEstimate, formatEur, formatNumber } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { NumberField, Pill, ToolShell, TOOL_COLORS, yearsAhead } from './toolkit';
import { fitFigure } from '../ui';
import { ChartFrame } from '../ChartFrame';
import { ChartTooltip } from '../ChartTooltip';
import { seriesData } from '../../lib/chartData';

export function Inflation() {
  const { t } = useTranslation('tools');
  const [capital, setCapital] = usePersistentState('badlen:tools:inflation:capital', 10000);
  const [rate, setRate] = usePersistentState('badlen:tools:inflation:rate', INFLATION_PCT);
  const [years, setYears] = usePersistentState('badlen:tools:inflation:years', 20);

  const { data, residual, lost } = useMemo(() => {
    const i = rate / 100;
    const pts = [];
    for (let t = 0; t <= years; t++) {
      pts.push({ year: t, nominal: capital, pouvoir: capital / Math.pow(1 + i, t) });
    }
    const res = capital / Math.pow(1 + i, years);
    return { data: pts, residual: res, lost: capital - res };
  }, [capital, rate, years]);

  return (
    <ToolShell
      inputs={
        <>
          <NumberField
            label={t('inflation.field.capital')}
            value={capital}
            onChange={setCapital}
            step={1000}
            unit="€"
          />
          <NumberField
            label={t('inflation.field.rate')}
            value={rate}
            onChange={setRate}
            step={0.1}
            min={0}
            max={30}
            decimals={1}
            unit="%"
          />
          <NumberField
            label={t('inflation.field.horizon')}
            value={years}
            onChange={setYears}
            step={1}
            min={1}
            max={60}
            unit={t('common.unitYears')}
          />
          <div className="rounded-card bg-brand-soft px-6 py-5 text-center">
            <p className="text-xs font-medium uppercase tracking-wider text-brand">
              {t('inflation.residualPower')}
            </p>
            <p className="tnum font-display text-5xl tracking-tight text-brand">
              <span style={fitFigure(formatEstimate(residual), '3rem')}>
                {formatEstimate(residual)}
              </span>
            </p>
          </div>
        </>
      }
      result={
        <>
          <p className="mb-1 text-center text-sm text-ink-faint">{t('inflation.resultTitle')}</p>
          <p className="mb-4 text-center text-xs text-ink-faint">
            {t('inflation.resultSubtitle', {
              capital: formatEur(capital),
              years,
              rate: formatNumber(rate, { maxDecimals: 2 }),
              residual: formatEstimate(residual),
            })}
          </p>
          <div className="mb-5 flex flex-wrap justify-center gap-2">
            <Pill
              color={TOOL_COLORS.initial}
              label={t('inflation.pill.nominal')}
              value={formatEur(capital, { compact: true })}
            />
            <Pill
              color={TOOL_COLORS.interest}
              label={t('inflation.pill.power')}
              value={formatEur(residual, { compact: true })}
            />
            <Pill
              color={TOOL_COLORS.contributions}
              label={t('inflation.pill.lost')}
              value={formatEur(lost, { compact: true })}
            />
          </div>
          <ChartFrame
            className="h-72"
            name={t('inflation.resultTitle')}
            typedInPage
            data={seriesData(data, yearsAhead(t), [
              {
                name: t('inflation.pill.power'),
                value: (p) => p.pouvoir,
                format: formatEstimate,
                relative: true,
              },
              {
                name: t('inflation.pill.nominal'),
                value: (p) => p.nominal,
                format: formatEstimate,
              },
            ])}
          >
            {/* ComposedChart because this mixes an area with a line. It began as a
                workaround for recharts 2, which dropped a Line placed inside an
                AreaChart and so never drew the dashed nominal-value reference the
                pill above announces. recharts 3 fixed that, so this is now simply
                the right component rather than a workaround. */}
            <ComposedChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
              <defs>
                <linearGradient id="inflation-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="var(--brand)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="year"
                {...AXIS}
                tickFormatter={(y: number) =>
                  y === 0 ? t('common.today') : t('common.yearsLabel', { years: y })
                }
                ticks={[0, Math.round(years / 2), years]}
              />
              <YAxis width={48} {...AXIS} tickFormatter={EUR_TICK} domain={[0, capital]} />
              <Tooltip
                isAnimationActive={false}
                content={<ChartTooltip typedInPage />}
                labelFormatter={(l) => {
                  const y = chartNumber(l);
                  return y === 0 ? t('common.today') : t('common.inYears', { count: y });
                }}
                formatter={(v, name) => [
                  formatEstimate(chartNumber(v)),
                  name === 'pouvoir' ? t('inflation.pill.power') : t('inflation.pill.nominal'),
                ]}
              />
              <Line
                type="monotone"
                dataKey="nominal"
                stroke="var(--ink-faint)"
                strokeWidth={1.5}
                strokeDasharray="4 4"
                dot={false}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="pouvoir"
                stroke="var(--brand)"
                strokeWidth={2}
                fill="url(#inflation-fill)"
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ChartFrame>
        </>
      }
    />
  );
}
