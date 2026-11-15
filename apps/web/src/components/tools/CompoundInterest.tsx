import { useMemo } from 'react';
import { EQUITY_REAL_RETURN_PCT, realToNominalPct } from '@badlen/shared';
import { Trans, useTranslation } from 'react-i18next';
import { Area, AreaChart, Tooltip, XAxis, YAxis } from 'recharts';
import { formatEstimate, formatEur, formatNumber } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { TooltipCard } from '../analytics/chartKit';
import { NumberField, Pill, ToolShell, TooltipRow, TOOL_COLORS, yearsAhead } from './toolkit';
import { AXIS, EUR_TICK } from '../../lib/chart';
import { ChartFrame } from '../ChartFrame';
import { InfoDot } from '../HoverCard';
import { seriesData } from '../../lib/chartData';

interface Point {
  year: number;
  value: number;
  contributions: number;
  interest: number;
}

function project(initial: number, monthly: number, years: number, ratePct: number): Point[] {
  const r = ratePct / 100;
  const rm = Math.pow(1 + r, 1 / 12) - 1;
  const pts: Point[] = [];
  for (let k = 0; k <= years; k++) {
    const m = k * 12;
    const fvInitial = initial * Math.pow(1 + r, k);
    const fvContrib = rm === 0 ? monthly * m : monthly * ((Math.pow(1 + rm, m) - 1) / rm);
    const value = fvInitial + fvContrib;
    const contributions = initial + monthly * m;
    pts.push({ year: k, value, contributions, interest: Math.max(0, value - contributions) });
  }
  return pts;
}

export function CompoundInterest() {
  const { t } = useTranslation('tools');
  const [initial, setInitial] = usePersistentState('badlen:tools:ci:initial', 10000);
  const [monthly, setMonthly] = usePersistentState('badlen:tools:ci:monthly', 100);
  const [years, setYears] = usePersistentState('badlen:tools:ci:years', 20);
  // This tool compounds the rate as typed and prints a future amount, so the field is a
  // nominal rate: the equity assumption is real, and the nominal that produces it is
  // derived rather than typed beside it, the same call the wealth simulator makes for
  // its equity column.
  const [rate, setRate] = usePersistentState(
    'badlen:tools:ci:rate',
    realToNominalPct(EQUITY_REAL_RETURN_PCT),
  );

  const data = useMemo(
    () => project(initial, monthly, years, rate),
    [initial, monthly, years, rate],
  );
  const last = data[data.length - 1]!;

  return (
    <ToolShell
      inputs={
        <>
          <NumberField
            label={t('compound.field.initial')}
            value={initial}
            onChange={setInitial}
            step={1000}
            unit="€"
          />
          <NumberField
            label={t('compound.field.monthly')}
            value={monthly}
            onChange={setMonthly}
            step={50}
            unit="€"
          />
          <NumberField
            label={t('compound.field.horizon')}
            value={years}
            onChange={setYears}
            step={1}
            min={1}
            max={70}
            unit={t('common.unitYears')}
          />
          <NumberField
            label={t('compound.field.rate')}
            value={rate}
            onChange={setRate}
            step={0.5}
            min={0}
            max={30}
            unit="%"
            decimals={2}
          />
        </>
      }
      result={
        <>
          <p className="text-center text-sm text-ink-faint">{t('compound.finalCapital')}</p>
          <p className="tnum text-center font-display text-5xl tracking-tight">
            {formatEstimate(last.value)}
          </p>
          <p className="mb-4 text-center text-sm text-ink-faint">
            {t('compound.afterYears', { years })}
          </p>
          <div className="mb-5 flex justify-center gap-2">
            <Pill
              color={TOOL_COLORS.interest}
              label={t('common.interest')}
              value={formatEur(last.interest, { compact: true })}
            />
            <Pill
              color={TOOL_COLORS.contributions}
              label={t('common.contributions')}
              value={formatEur(last.contributions, { compact: true })}
            />
          </div>
          <ChartFrame
            className="h-52"
            name={t('compound.finalCapital')}
            typedInPage
            data={seriesData(data, yearsAhead(t), [
              {
                name: t('compound.finalCapital'),
                value: (p) => p.value,
                format: formatEstimate,
                relative: true,
              },
              {
                name: t('common.contributions'),
                value: (p) => p.contributions,
                format: formatEstimate,
              },
              { name: t('common.interest'), value: (p) => p.interest, format: formatEstimate },
            ])}
          >
            <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
              <XAxis
                dataKey="year"
                {...AXIS}
                tickFormatter={(y: number) =>
                  y === 0 ? t('common.today') : y === years ? t('common.axisFuture', { years }) : ''
                }
                ticks={[0, Math.round(years / 2), years]}
              />
              <YAxis width={44} {...AXIS} tickFormatter={EUR_TICK} />
              <Tooltip isAnimationActive={false} content={<CiTooltip />} />
              <Area
                type="monotone"
                dataKey="contributions"
                stackId="1"
                stroke={TOOL_COLORS.contributions}
                fill={TOOL_COLORS.contributions}
                fillOpacity={0.18}
                strokeWidth={2}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="interest"
                stackId="1"
                stroke={TOOL_COLORS.interest}
                fill={TOOL_COLORS.interest}
                fillOpacity={0.18}
                strokeWidth={2}
                isAnimationActive={false}
              />
            </AreaChart>
          </ChartFrame>
          <p className="mt-5 text-center text-sm leading-relaxed text-ink-soft">
            <Trans
              t={t}
              i18nKey="compound.summary"
              values={{
                initial: formatEur(initial),
                monthly: formatEur(monthly),
                years,
                rate: formatNumber(rate, { maxDecimals: 2 }),
                final: formatEstimate(last.value),
              }}
              components={{ b: <b className="text-ink" /> }}
            />
          </p>
          <p className="mt-3 flex items-baseline justify-center gap-1 text-center text-xs text-ink-faint">
            {t('compound.convention')}
            <InfoDot text={t('compound.conventionDetail')} />
          </p>
        </>
      }
    />
  );
}

function CiTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: Point }> }) {
  const { t } = useTranslation('tools');
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  return (
    <TooltipCard typedInPage>
      <p className="font-medium text-ink">
        {p.year === 0 ? t('common.today') : t('common.inYears', { count: p.year })} :{' '}
        {formatEstimate(p.value)}
      </p>
      <div className="my-1.5 h-px bg-line" />
      <TooltipRow
        color={TOOL_COLORS.interest}
        label={t('common.interest')}
        value={formatEstimate(p.interest)}
      />
      <TooltipRow
        color={TOOL_COLORS.contributions}
        label={t('common.contributions')}
        value={formatEstimate(p.contributions)}
      />
    </TooltipCard>
  );
}
