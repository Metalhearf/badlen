import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { StatTile } from '../../components/ui';
import { TOOLTIP_STYLE } from '../../lib/chart';
import { chartNumber, formatEur, formatNumber } from '../../lib/format';
import { Money, MoneyText, usePrivacyFormat } from '../../lib/privacy';
import { formatDate } from '../../lib/prefs';
import type { LoanAmortization } from '../../lib/realEstate';

/** A mortgage read from its amortization: what it costs a month, how far it has
 * been paid down, and the two charts that show where the money goes. */
export function LoanBlock({ loan }: { loan: LoanAmortization }) {
  const { t } = useTranslation('realEstate');
  const pf = usePrivacyFormat();

  // Per-year principal/interest, derived from the cumulative schedule.
  const yearly = useMemo(() => {
    const out: { date: string; capital: number; interest: number }[] = [];
    for (let i = 1; i < loan.schedule.length; i++) {
      const a = loan.schedule[i]!;
      const b = loan.schedule[i - 1]!;
      out.push({
        date: a.date,
        capital: Math.round(a.principalCum - b.principalCum),
        interest: Math.round(a.interestCum - b.interestCum),
      });
    }
    return out;
  }, [loan.schedule]);

  const year = (iso: string) => new Date(iso).getUTCFullYear().toString();
  const eur0 = (v: number) => formatEur(v, { compact: true });
  const todayYear = new Date().getUTCFullYear().toString();

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
            {t('loan.monthly')}
          </p>
          <div className="font-display text-2xl tabular-nums">
            <Money>{formatEur(loan.monthlyPayment)}</Money>
          </div>
          <p className="mt-1 text-xs text-ink-soft">
            <MoneyText>
              {t('loan.splitNote', {
                capital: formatEur(loan.currentPrincipal),
                interest: formatEur(loan.currentInterest),
              })}
            </MoneyText>
          </p>
        </div>
        <div className="text-right text-sm">
          <div className="text-ink-soft">
            {t('loan.payoff')}:{' '}
            <span className="tabular-nums text-ink">{formatDate(loan.payoffDate)}</span>
          </div>
          <div className="text-ink-faint">
            {t('loan.remaining', { months: loan.monthsRemaining })} ·{' '}
            {t('loan.rate', { rate: formatRate(loan.ratePct) })}
          </div>
        </div>
      </div>

      {/* Progress */}
      <div>
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="text-ink-soft">
            {t('loan.progress', { pct: formatNumber(loan.progressPct) })}
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-2">
          <div
            className="h-full rounded-full"
            style={{ width: `${loan.progressPct}%`, background: 'var(--positive)' }}
          />
        </div>
      </div>

      {/* Key figures */}
      <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
        <StatTile
          label={t('loan.paidPrincipal')}
          money
          value={formatEur(loan.paidPrincipal)}
          valueClass="text-positive"
        />
        <StatTile
          label={t('loan.paidInterest')}
          money
          value={formatEur(loan.paidInterest)}
          valueClass="text-negative"
        />
        <StatTile label={t('loan.totalInterest')} money value={formatEur(loan.totalInterest)} />
      </div>

      {/* Two charts side by side to keep the loan detail compact */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Yearly principal vs interest: shows the shift from interest-heavy to principal-heavy */}
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-faint">
            {t('loan.splitChart')}
          </p>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={yearly} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis
                dataKey="date"
                tickFormatter={year}
                tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                interval={1}
              />
              <YAxis
                tickFormatter={(v: number) => pf.axis(eur0(v))}
                tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                width={48}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                labelFormatter={(l) => year(String(l))}
                formatter={(v, n) => [
                  pf.amount(formatEur(chartNumber(v))),
                  n === 'capital' ? t('loan.capital') : t('loan.interest'),
                ]}
              />
              <ReferenceLine
                x={yearly.find((p) => year(p.date) === todayYear)?.date}
                stroke="var(--ink-faint)"
                strokeDasharray="3 3"
              />
              <Bar
                dataKey="interest"
                stackId="s"
                fill="var(--negative)"
                isAnimationActive={false}
              />
              <Bar
                dataKey="capital"
                stackId="s"
                fill="var(--positive)"
                radius={[2, 2, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Remaining balance over time */}
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-faint">
            {t('loan.balanceChart')}
          </p>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={loan.schedule} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id="reBal" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--c-real-estate)" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="var(--c-real-estate)" stopOpacity={0.03} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis
                dataKey="date"
                tickFormatter={year}
                tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                interval={2}
              />
              <YAxis
                tickFormatter={(v: number) => pf.axis(eur0(v))}
                tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                width={48}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                labelFormatter={(l) => formatDate(String(l))}
                formatter={(v) => [pf.amount(formatEur(chartNumber(v))), t('totals.debt')]}
              />
              <ReferenceLine
                x={loan.schedule.find((p) => year(p.date) === todayYear)?.date}
                stroke="var(--ink-faint)"
                strokeDasharray="3 3"
                label={{
                  value: t('loan.today'),
                  fill: 'var(--ink-faint)',
                  fontSize: 10,
                  position: 'insideTopRight',
                }}
              />
              <Area
                type="monotone"
                dataKey="balance"
                stroke="var(--c-real-estate)"
                strokeWidth={2}
                fill="url(#reBal)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

function formatRate(rate: number): string {
  return formatNumber(rate, { decimals: 2 });
}
