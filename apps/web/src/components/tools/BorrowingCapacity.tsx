import { useTranslation } from 'react-i18next';
import { HCSF_MAX_DEBT_RATIO_PCT, loanFromInstalment } from '@badlen/shared';
import { Bar, BarChart, Cell, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS, BAR_CURSOR, EUR_TICK } from '../../lib/chart';
import { chartNumber, formatEstimate, formatEur, pctSign } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { NumberField, Pill, ToolShell, TOOL_COLORS } from './toolkit';
import { ChartFrame } from '../ChartFrame';
import { ChartTooltip } from '../ChartTooltip';
import { seriesData } from '../../lib/chartData';

// Durations offered on the chart (years), beside the one typed, which drives the headline.
const DURATIONS = [10, 15, 20, 25, 30];

// Present value of a fixed monthly payment: how much you can borrow for a given
// monthly capacity, annual rate and number of years. The inverse of the instalment the
// mortgage simulator and the API both compute, and asserted to be its inverse in
// `loan.test.ts`, a formula written the other way round is still a second copy.
function maxLoan(monthly: number, years: number, ratePct: number, insurancePct: number): number {
  return loanFromInstalment(monthly, ratePct, years * 12, insurancePct);
}

export function BorrowingCapacity() {
  const { t } = useTranslation('tools');
  const [income1, setIncome1] = usePersistentState('badlen:tools:cap:income1', 2500);
  const [income2, setIncome2] = usePersistentState('badlen:tools:cap:income2', 0);
  const [debt, setDebt] = usePersistentState('badlen:tools:cap:debt', 0);
  const [ratio, setRatio] = usePersistentState('badlen:tools:cap:ratio', HCSF_MAX_DEBT_RATIO_PCT);
  const [rate, setRate] = usePersistentState('badlen:tools:cap:rate', 3.5);
  const [years, setYears] = usePersistentState('badlen:tools:cap:years', 20);
  // The mortgage simulator's own default, so the two tools price one loan alike.
  const [insurance, setInsurance] = usePersistentState('badlen:tools:cap:insurance', 0.15);

  const income = income1 + income2;
  // HCSF debt-service ratio: total monthly debt capped at `ratio` % of net income.
  const maxMonthly = Math.max(0, (income * ratio) / 100 - debt);
  const selected = years;
  const durations = DURATIONS.includes(years)
    ? DURATIONS
    : [...DURATIONS, years].sort((a, b) => a - b);
  const data = durations.map((d) => ({
    years: d,
    amount: Math.round(maxLoan(maxMonthly, d, rate, insurance)),
    active: d === selected,
  }));
  const capacity = maxLoan(maxMonthly, selected, rate, insurance);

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
            label={t('capacity.field.insurance')}
            value={insurance}
            onChange={setInsurance}
            step={0.05}
            min={0}
            max={5}
            unit="%"
            decimals={2}
          />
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
              {formatEstimate(capacity)}
            </span>
          </p>
          <p className="mb-4 text-center text-xs text-ink-faint">{t('capacity.resultSubtitle')}</p>
          <ChartFrame
            className="h-64"
            name={t('capacity.resultTitle', { years: selected })}
            typedInPage
            data={seriesData(
              data,
              {
                name: t('capacity.field.years'),
                label: (d) => t('common.yearsLabel', { years: d.years }),
              },
              [
                {
                  name: t('capacity.tooltipLabel'),
                  value: (d) => d.amount,
                  format: formatEstimate,
                },
              ],
            )}
          >
            <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
              <XAxis
                dataKey="years"
                {...AXIS}
                interval={0}
                tickFormatter={(v: number) => t('common.yearsLabel', { years: v })}
              />
              <YAxis width={52} {...AXIS} tickFormatter={EUR_TICK} />
              <Tooltip
                isAnimationActive={false}
                cursor={BAR_CURSOR}
                content={<ChartTooltip typedInPage />}
                formatter={(v) => [formatEstimate(chartNumber(v)), t('capacity.tooltipLabel')]}
                labelFormatter={(v) => t('common.yearsLabel', { years: chartNumber(v) })}
              />
              <Bar dataKey="amount" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                {data.map((d) => (
                  <Cell key={d.years} fill={d.active ? 'var(--brand)' : 'var(--c-other)'} />
                ))}
              </Bar>
            </BarChart>
          </ChartFrame>
          <div className="mt-4 flex flex-wrap gap-2">
            <Pill
              color={TOOL_COLORS.initial}
              label={t('capacity.pill.income')}
              value={`${formatEur(income)}/${t('capacity.perMonth')}`}
            />
            <Pill
              color={TOOL_COLORS.interest}
              label={t('capacity.pill.ratio')}
              value={`${ratio}${pctSign()}`}
            />
          </div>
          {/* The reader's own figure, not the ceiling: the note used to spell 35 while
              the field above it accepted anything, so typing 33 produced a result
              computed at 33 under a sentence that said 35. */}
          <p className="mt-4 text-xs text-ink-faint">{t('capacity.note', { ratio })}</p>
        </>
      }
    />
  );
}
