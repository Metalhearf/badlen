import { useMemo } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatEur, formatNumber } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { NumberField, Pill, ToolShell, TOOL_COLORS } from './toolkit';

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
  const [initial, setInitial] = usePersistentState('badlen:outils:ci:initial', 10000);
  const [monthly, setMonthly] = usePersistentState('badlen:outils:ci:monthly', 100);
  const [years, setYears] = usePersistentState('badlen:outils:ci:years', 20);
  const [rate, setRate] = usePersistentState('badlen:outils:ci:rate', 5);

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
            {formatEur(last.value)}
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
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                <XAxis
                  dataKey="year"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(y: number) =>
                    y === 0
                      ? t('common.today')
                      : y === years
                        ? t('common.axisFuture', { years })
                        : ''
                  }
                  ticks={[0, Math.round(years / 2), years]}
                />
                <YAxis
                  width={44}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(v: number) => formatEur(v, { compact: true })}
                />
                <Tooltip content={<CiTooltip />} />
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
            </ResponsiveContainer>
          </div>
          <p className="mt-5 text-center text-sm leading-relaxed text-ink-soft">
            <Trans
              t={t}
              i18nKey="compound.summary"
              values={{
                initial: formatEur(initial),
                monthly: formatEur(monthly),
                years,
                rate: formatNumber(rate, { maxDecimals: 2 }),
                final: formatEur(last.value),
              }}
              components={{ b: <b className="text-ink" /> }}
            />
          </p>
          <p className="mt-3 text-center text-xs text-ink-faint">{t('compound.convention')}</p>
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
    <div className="rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]">
      <p className="font-medium text-ink">
        {p.year === 0 ? t('common.today') : t('common.inYears', { count: p.year })} :{' '}
        {formatEur(p.value)}
      </p>
      <div className="my-1.5 h-px bg-line" />
      <p className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ background: TOOL_COLORS.interest }} />
        <span className="text-ink-soft">{t('common.interest')}</span>
        <span className="tnum ml-auto text-ink">{formatEur(p.interest)}</span>
      </p>
      <p className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ background: TOOL_COLORS.contributions }} />
        <span className="text-ink-soft">{t('common.contributions')}</span>
        <span className="tnum ml-auto text-ink">{formatEur(p.contributions)}</span>
      </p>
    </div>
  );
}
