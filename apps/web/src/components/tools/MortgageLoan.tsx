import { useMemo } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatEur } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { NumberField, Pill, ToolShell, TOOL_COLORS } from './toolkit';

interface YearBar {
  year: number;
  capital: number;
  interest: number;
  insurance: number;
}

function amortize(amount: number, years: number, ratePct: number, insPct: number) {
  const n = years * 12;
  const rm = ratePct / 100 / 12;
  const payment = rm === 0 ? amount / n : (amount * rm) / (1 - Math.pow(1 + rm, -n));
  const insuranceMonthly = (amount * (insPct / 100)) / 12;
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
    monthly: payment + insuranceMonthly,
    totalInterest,
    totalInsurance,
    totalCost: totalInterest + totalInsurance,
    bars,
  };
}

export function MortgageLoan() {
  const { t } = useTranslation('tools');
  const [amount, setAmount] = usePersistentState('badlen:outils:pret:amount', 100000);
  const [years, setYears] = usePersistentState('badlen:outils:pret:years', 20);
  const [rate, setRate] = usePersistentState('badlen:outils:pret:rate', 3.5);
  const [insurance, setInsurance] = usePersistentState('badlen:outils:pret:insurance', 0.15);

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
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={r.bars}
                margin={{ top: 4, right: 4, bottom: 0, left: 4 }}
                barCategoryGap={2}
              >
                <XAxis
                  dataKey="year"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(y: number) =>
                    y === 1
                      ? t('common.today')
                      : y === years
                        ? t('common.yearsLabel', { years })
                        : ''
                  }
                  ticks={[1, years]}
                />
                <YAxis
                  width={44}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(v: number) => formatEur(v, { compact: true })}
                />
                <Tooltip content={<LoanTooltip />} cursor={{ fill: 'var(--surface-2)' }} />
                <Bar dataKey="capital" stackId="1" fill={TOOL_COLORS.capital} />
                <Bar dataKey="interest" stackId="1" fill={TOOL_COLORS.interestLoan} />
                <Bar
                  dataKey="insurance"
                  stackId="1"
                  fill={TOOL_COLORS.insurance}
                  radius={[2, 2, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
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
    <div className="rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]">
      <p className="mb-1 font-medium text-ink">{t('mortgage.tooltipTitle', { year: p.year })}</p>
      {rows.map(([label, value, color]) => (
        <p key={label} className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: color }} />
          <span className="text-ink-soft">{label}</span>
          <span className="tnum ml-auto text-ink">{formatEur(value)}</span>
        </p>
      ))}
    </div>
  );
}
