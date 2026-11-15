import { useMemo } from 'react';
import { loanInstalment } from '@badlen/shared';
import { Trans, useTranslation } from 'react-i18next';
import { Bar, BarChart, Tooltip, XAxis, YAxis } from 'recharts';
import { formatEur } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { TooltipCard } from '../analytics/chartKit';
import { NumberField, Pill, ToolShell, TooltipRow, TOOL_COLORS } from './toolkit';
import { AXIS, BAR_CURSOR, EUR_TICK } from '../../lib/chart';
import { ChartFrame } from '../ChartFrame';
import { seriesData, wholeEur } from '../../lib/chartData';

interface YearBar {
  year: number;
  capital: number;
  interest: number;
  insurance: number;
}

function amortize(amount: number, years: number, ratePct: number, insPct: number) {
  const n = years * 12;
  const rm = ratePct / 100 / 12;
  // The same instalment the API amortizes a real loan with, insurance included here
  // because this tool has the field for it and no loan account has the column.
  const {
    payment,
    insurance: insuranceMonthly,
    monthly,
  } = loanInstalment({
    principal: amount,
    ratePct,
    termMonths: n,
    insurancePct: insPct,
  });
  const bars: YearBar[] = [];
  let balance = amount;
  let totalInterest = 0;
  for (let y = 1; y <= years; y++) {
    let capY = 0;
    let intY = 0;
    for (let mo = 0; mo < 12; mo++) {
      const interest = balance * rm;
      const principal = payment - interest;
      balance = Math.max(0, balance - principal);
      capY += principal;
      intY += interest;
      totalInterest += interest;
    }
    bars.push({ year: y, capital: capY / 12, interest: intY / 12, insurance: insuranceMonthly });
  }
  const totalInsurance = insuranceMonthly * n;
  return {
    payment,
    insuranceMonthly,
    monthly,
    totalInterest,
    totalInsurance,
    totalCost: totalInterest + totalInsurance,
    bars,
  };
}

export function MortgageLoan() {
  const { t } = useTranslation('tools');
  const [amount, setAmount] = usePersistentState('badlen:tools:loan:amount', 100000);
  const [years, setYears] = usePersistentState('badlen:tools:loan:years', 20);
  const [rate, setRate] = usePersistentState('badlen:tools:loan:rate', 3.5);
  const [insurance, setInsurance] = usePersistentState('badlen:tools:loan:insurance', 0.15);

  const r = useMemo(
    () => amortize(amount, years, rate, insurance),
    [amount, years, rate, insurance],
  );

  return (
    <ToolShell
      inputs={
        <>
          <NumberField
            label={t('mortgage.field.amount')}
            value={amount}
            onChange={setAmount}
            step={5000}
            unit="€"
          />
          <NumberField
            label={t('mortgage.field.years')}
            value={years}
            onChange={setYears}
            step={1}
            min={1}
            max={30}
            unit={t('common.unitYears')}
          />
          <NumberField
            label={t('mortgage.field.rate')}
            value={rate}
            onChange={setRate}
            step={0.1}
            min={0}
            max={20}
            unit="%"
            decimals={2}
          />
          <NumberField
            label={t('mortgage.field.insurance')}
            value={insurance}
            onChange={setInsurance}
            step={0.05}
            min={0}
            max={5}
            unit="%"
            decimals={2}
          />
        </>
      }
      result={
        <>
          <p className="text-center text-sm text-ink-faint">{t('mortgage.monthlyPayment')}</p>
          <p className="tnum text-center font-display text-5xl tracking-tight">
            {formatEur(r.monthly)}
          </p>
          <p className="mb-4 text-center text-sm text-ink-faint">
            {t('mortgage.ofWhichInsurance', { amount: formatEur(r.insuranceMonthly) })}
          </p>
          <dl className="mb-4 space-y-1.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-ink-soft">{t('mortgage.totalCost')}</dt>
              <dd className="tnum font-medium">{formatEur(r.totalCost)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-soft">{t('mortgage.ofWhichInsuranceLabel')}</dt>
              <dd className="tnum font-medium">{formatEur(r.totalInsurance)}</dd>
            </div>
          </dl>
          <div className="mb-4 flex justify-center gap-2">
            <Pill color={TOOL_COLORS.capital} label={t('mortgage.pill.capital')} value="" />
            <Pill color={TOOL_COLORS.interestLoan} label={t('mortgage.pill.interest')} value="" />
            <Pill color={TOOL_COLORS.insurance} label={t('mortgage.pill.insurance')} value="" />
          </div>
          <ChartFrame
            className="h-52"
            name={t('mortgage.monthlyPayment')}
            typedInPage
            data={seriesData(
              r.bars,
              {
                name: t('common:chart.year'),
                label: (p) => t('common:chart.yearN', { year: p.year }),
              },
              [
                { name: t('mortgage.pill.capital'), value: (p) => p.capital, format: wholeEur },
                { name: t('mortgage.pill.interest'), value: (p) => p.interest, format: wholeEur },
                { name: t('mortgage.pill.insurance'), value: (p) => p.insurance, format: wholeEur },
              ],
            )}
          >
            <BarChart
              data={r.bars}
              margin={{ top: 4, right: 4, bottom: 0, left: 4 }}
              barCategoryGap={2}
            >
              <XAxis
                dataKey="year"
                {...AXIS}
                tickFormatter={(y: number) =>
                  y === 1 ? t('common.today') : y === years ? t('common.yearsLabel', { years }) : ''
                }
                ticks={[1, years]}
              />
              <YAxis width={44} {...AXIS} tickFormatter={EUR_TICK} />
              <Tooltip isAnimationActive={false} content={<LoanTooltip />} cursor={BAR_CURSOR} />
              <Bar dataKey="capital" stackId="1" fill={TOOL_COLORS.capital} />
              <Bar dataKey="interest" stackId="1" fill={TOOL_COLORS.interestLoan} />
              <Bar
                dataKey="insurance"
                stackId="1"
                fill={TOOL_COLORS.insurance}
                radius={[2, 2, 0, 0]}
              />
            </BarChart>
          </ChartFrame>
          <p className="mt-5 text-center text-sm leading-relaxed text-ink-soft">
            <Trans
              t={t}
              i18nKey="mortgage.summary"
              values={{ amount: formatEur(amount), years, monthly: formatEur(r.monthly) }}
              components={{ b: <b className="text-ink" /> }}
            />
          </p>
        </>
      }
    />
  );
}

function LoanTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: YearBar }>;
}) {
  const { t } = useTranslation('tools');
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  const rows: Array<[string, number, string]> = [
    [t('mortgage.pill.capital'), p.capital, TOOL_COLORS.capital],
    [t('mortgage.pill.interest'), p.interest, TOOL_COLORS.interestLoan],
    [t('mortgage.pill.insurance'), p.insurance, TOOL_COLORS.insurance],
  ];
  return (
    <TooltipCard typedInPage>
      <p className="mb-1 font-medium text-ink">{t('mortgage.tooltipTitle', { year: p.year })}</p>
      {rows.map(([label, value, color]) => (
        <TooltipRow key={label} color={color} label={label} value={formatEur(value)} />
      ))}
    </TooltipCard>
  );
}
