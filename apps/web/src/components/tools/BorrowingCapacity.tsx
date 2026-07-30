import { useTranslation } from 'react-i18next';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { TOOLTIP_STYLE } from '../../lib/chart';
import { chartNumber, formatEur } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { NumberField, Pill, ToolShell, TOOL_COLORS } from './toolkit';

// Durations offered on the chart (years). The selected one drives the headline.
const DURATIONS = [10, 15, 20, 25, 30];

// Present value of a fixed monthly payment: how much you can borrow for a given
// monthly capacity, annual rate and number of years.
function maxLoan(monthly: number, years: number, ratePct: number): number {
  const n = years * 12;
  const rm = ratePct / 100 / 12;
  if (monthly <= 0) return 0;
  return rm === 0 ? monthly * n : (monthly * (1 - Math.pow(1 + rm, -n))) / rm;
}

export function BorrowingCapacity() {
  const { t } = useTranslation('tools');
  const [income1, setIncome1] = usePersistentState('badlen:outils:cap:income1', 2500);
  const [income2, setIncome2] = usePersistentState('badlen:outils:cap:income2', 0);
  const [debt, setDebt] = usePersistentState('badlen:outils:cap:debt', 0);
  const [ratio, setRatio] = usePersistentState('badlen:outils:cap:ratio', 35);
  const [rate, setRate] = usePersistentState('badlen:outils:cap:rate', 3.5);
  const [years, setYears] = usePersistentState('badlen:outils:cap:years', 20);

  const income = income1 + income2;
  // HCSF debt-service ratio: total monthly debt capped at `ratio` % of net income.
  const maxMonthly = Math.max(0, (income * ratio) / 100 - debt);
  const selected = DURATIONS.reduce((a, b) => (Math.abs(b - years) < Math.abs(a - years) ? b : a));
  const data = DURATIONS.map((d) => ({
    years: d,
    amount: Math.round(maxLoan(maxMonthly, d, rate)),
    active: d === selected,
  }));
  const capacity = maxLoan(maxMonthly, selected, rate);

  return (
    <ToolShell
      inputs={
        <>
          <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
            <NumberField
              label={t('capacity.field.income1')}
              value={income1}
              onChange={setIncome1}
              step={100}
              unit="€"
            />
            <NumberField
              label={t('capacity.field.income2')}
              value={income2}
              onChange={setIncome2}
              step={100}
              unit="€"
            />
          </div>
          <NumberField
            label={t('capacity.field.debt')}
            value={debt}
            onChange={setDebt}
            step={50}
            unit="€"
          />
          <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
            <NumberField
              label={t('capacity.field.ratio')}
              value={ratio}
              onChange={setRatio}
              step={1}
              min={1}
              max={100}
              unit="%"
            />
            <NumberField
              label={t('capacity.field.rate')}
              value={rate}
              onChange={setRate}
              step={0.1}
              min={0}
              max={25}
              decimals={2}
              unit="%"
            />
          </div>
          <NumberField
            label={t('capacity.field.years')}
            value={years}
            onChange={setYears}
            step={1}
            min={1}
            max={30}
            unit={t('capacity.yearsUnit')}
          />
          <div className="rounded-card bg-brand-soft px-6 py-5 text-center">
            <p className="text-xs font-medium uppercase tracking-wider text-brand">
              {t('capacity.maxMonthly')}
            </p>
            <p className="tnum font-display text-4xl tracking-tight text-brand">
              {formatEur(maxMonthly)}
            </p>
          </div>
        </>
      }
      result={
        <>
          <p className="text-center text-sm text-ink-faint">
            {t('capacity.resultTitle', { years: selected })}
          </p>
          <p className="mb-1 text-center">
            <span className="tnum font-display text-4xl tracking-tight text-ink">
              {formatEur(capacity)}
            </span>
          </p>
          <p className="mb-4 text-center text-xs text-ink-faint">{t('capacity.resultSubtitle')}</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
                <XAxis
                  dataKey="years"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  interval={0}
                  tickFormatter={(v: number) => t('common.yearsLabel', { years: v })}
                />
                <YAxis
                  width={52}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(v: number) => formatEur(v, { compact: true })}
                />
                <Tooltip
                  cursor={{ fill: 'var(--surface-2)' }}
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(v) => [formatEur(chartNumber(v)), t('capacity.tooltipLabel')]}
                  labelFormatter={(v) => t('common.yearsLabel', { years: chartNumber(v) })}
                />
                <Bar dataKey="amount" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                  {data.map((d) => (
                    <Cell key={d.years} fill={d.active ? 'var(--brand)' : 'var(--c-other)'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Pill
              color={TOOL_COLORS.initial}
              label={t('capacity.pill.income')}
              value={`${formatEur(income)}/${t('capacity.perMonth')}`}
            />
            <Pill
              color={TOOL_COLORS.interest}
              label={t('capacity.pill.ratio')}
              value={`${ratio} %`}
            />
          </div>
          <p className="mt-4 text-xs text-ink-faint">{t('capacity.note')}</p>
        </>
      }
    />
  );
}
