import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TOOLTIP_STYLE } from '../../lib/chart';
import { chartNumber, formatEur } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { NumberField, Pill, ToolShell, TOOL_COLORS } from './toolkit';

export function SavingsGoal() {
  const { t } = useTranslation('tools');
  const [target, setTarget] = usePersistentState('badlen:outils:goal:target', 100000);
  const [start, setStart] = usePersistentState('badlen:outils:goal:start', 5000);
  const [rate, setRate] = usePersistentState('badlen:outils:goal:rate', 6);
  const [years, setYears] = usePersistentState('badlen:outils:goal:years', 10);

  const { data, monthly, totalContrib, reachable } = useMemo(() => {
    const rm = rate / 100 / 12;
    const n = Math.max(1, Math.round(years * 12));
    const growth = Math.pow(1 + rm, n);
    const startFv = start * growth;
    // Required monthly payment so that startFv + PMT * annuityFactor === target.
    const annuity = rm === 0 ? n : (growth - 1) / rm;
    const pmt = Math.max(0, (target - startFv) / annuity);
    const pts = [];
    for (let y = 0; y <= years; y++) {
      const m = Math.round(y * 12);
      const g = Math.pow(1 + rm, m);
      const capital = start * g + (rm === 0 ? pmt * m : pmt * ((g - 1) / rm));
      pts.push({ year: y, capital, objectif: target });
    }
    return {
      data: pts,
      monthly: pmt,
      totalContrib: pmt * n,
      reachable: startFv < target,
    };
  }, [target, start, rate, years]);

  return (
    <ToolShell
      inputs={
        <>
          <NumberField
            label={t('savings.field.target')}
            value={target}
            onChange={setTarget}
            step={5000}
            unit="€"
          />
          <NumberField
            label={t('savings.field.start')}
            value={start}
            onChange={setStart}
            step={1000}
            unit="€"
          />
          <NumberField
            label={t('savings.field.rate')}
            value={rate}
            onChange={setRate}
            step={0.5}
            min={0}
            max={30}
            decimals={1}
            unit="%"
          />
          <NumberField
            label={t('savings.field.horizon')}
            value={years}
            onChange={setYears}
            step={1}
            min={1}
            max={60}
            unit={t('common.unitYears')}
          />
          <div className="rounded-card bg-brand-soft px-6 py-5 text-center">
            <p className="text-xs font-medium uppercase tracking-wider text-brand">
              {t('savings.monthlyRequired')}
            </p>
            <p className="tnum font-display text-5xl tracking-tight text-brand">
              {formatEur(monthly)}
            </p>
          </div>
        </>
      }
      result={
        <>
          <p className="mb-1 text-center text-sm text-ink-faint">{t('savings.resultTitle')}</p>
          <p className="mb-4 text-center text-xs text-ink-faint">
            {reachable
              ? t('savings.resultReachable', {
                  target: formatEur(target),
                  years,
                  monthly: formatEur(monthly),
                })
              : t('savings.resultUnreachable')}
          </p>
          <div className="mb-5 flex flex-wrap justify-center gap-2">
            <Pill
              color={TOOL_COLORS.initial}
              label={t('savings.pill.start')}
              value={formatEur(start, { compact: true })}
            />
            <Pill
              color={TOOL_COLORS.contributions}
              label={t('common.contributions')}
              value={formatEur(totalContrib, { compact: true })}
            />
            <Pill
              color={TOOL_COLORS.interest}
              label={t('savings.pill.target')}
              value={formatEur(target, { compact: true })}
            />
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                <defs>
                  <linearGradient id="goal-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="var(--brand)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="year"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(y: number) =>
                    y === 0 ? t('common.today') : t('common.yearsLabel', { years: y })
                  }
                  ticks={[0, Math.round(years / 2), years]}
                />
                <YAxis
                  width={48}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(v: number) => formatEur(v, { compact: true })}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  labelFormatter={(l) => {
                    const y = chartNumber(l);
                    return y === 0 ? t('common.today') : t('common.inYears', { count: y });
                  }}
                  formatter={(v) => [formatEur(chartNumber(v)), t('savings.tooltipCapital')]}
                />
                <ReferenceLine y={target} stroke="var(--ink-faint)" strokeDasharray="4 4" />
                <Area
                  type="monotone"
                  dataKey="capital"
                  stroke="var(--brand)"
                  strokeWidth={2}
                  fill="url(#goal-fill)"
                  dot={false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </>
      }
    />
  );
}
