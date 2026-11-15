import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartFrame } from '../../components/ChartFrame';
import { StatTile } from '../../components/ui';
import { AXIS_TICK, GRID } from '../../lib/chart';
import { chartNumber, formatEur, formatNumber } from '../../lib/format';
import { Money, MoneyText, usePrivacyFormat } from '../../lib/privacy';
import { formatDate } from '../../lib/preferences';
import type { LoanRow } from '../../lib/realEstate';
import { ChartTooltip } from '../../components/ChartTooltip';
import { BY_DATE, seriesData, wholeEur } from '../../lib/chartData';

/**
 * A loan read the way the API answers it: what it OWES, and, when its terms can build one,
 * the schedule they imply.
 *
 * The debt at the top is the balance the reader stated, and the card is arranged around
 * the difference between that datum and the model beside it. Everything below the debt
 * comes from the schedule, so a loan whose terms are incomplete draws the debt and stops
 * there: it has a capital restant dû, it has no repartition. Drawing nothing at all for
 * such a loan is how a reader's borrowings reach no screen of the application.
 */
export function LoanBlock({ loan }: { loan: LoanRow }) {
  const { t } = useTranslation('realEstate');
  const pf = usePrivacyFormat();
  const sched = loan.schedule;

  // Per-year principal/interest, derived from the cumulative schedule.
  const yearly = useMemo(() => {
    const out: { date: string; capital: number; interest: number }[] = [];
    const points = sched?.points ?? [];
    for (let i = 1; i < points.length; i++) {
      const a = points[i]!;
      const b = points[i - 1]!;
      out.push({
        date: a.date,
        capital: Math.round(a.principalCum - b.principalCum),
        interest: Math.round(a.interestCum - b.interestCum),
      });
    }
    return out;
  }, [sched]);

  const year = (iso: string) => new Date(iso).getUTCFullYear().toString();
  const eur0 = (v: number) => formatEur(v, { compact: true });
  const todayYear = new Date().getUTCFullYear().toString();
  /* What the model says today, said out loud only where it differs from the datum: a
     reader who repaid ahead of time reads why the curve below sits higher, and every other
     reader reads one figure and no arithmetic. Half a euro of tolerance, because the two
     are computed from different numbers. */
  const modelDiffers =
    sched !== null && Math.abs(sched.modelledBalance - loan.remainingBalance) > 0.5;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
            {t('totals.debt')}
          </p>
          <div className="font-display text-2xl tabular-nums">
            <Money>{formatEur(loan.remainingBalance)}</Money>
          </div>
          {modelDiffers && (
            <p className="mt-1 text-xs text-ink-faint">
              <MoneyText>
                {t('loan.scheduleWouldSay', { amount: formatEur(sched.modelledBalance) })}
              </MoneyText>
            </p>
          )}
          {sched && (
            <p className="mt-1 text-xs text-ink-soft">
              <MoneyText>
                {t('loan.monthlyNote', {
                  monthly: formatEur(sched.monthlyPayment),
                  capital: formatEur(sched.currentPrincipal),
                  interest: formatEur(sched.currentInterest),
                })}
              </MoneyText>
            </p>
          )}
        </div>
        <div className="text-right text-sm">
          {sched ? (
            <>
              <div className="text-ink-soft">
                {t('loan.payoff')}:{' '}
                <span className="tabular-nums text-ink">{formatDate(sched.payoffDate)}</span>
              </div>
              <div className="text-ink-faint">
                {t('loan.remaining', { months: sched.monthsRemaining })} ·{' '}
                {t('loan.rate', { rate: formatRate(loan.ratePct) })}
              </div>
            </>
          ) : (
            <p className="measure-line text-xs text-ink-faint">{t('loan.noSchedule')}</p>
          )}
        </div>
      </div>

      {sched && (
        <>
          {/* Progress */}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="text-ink-soft">
                {t('loan.progress', { pct: formatNumber(sched.progressPct) })}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-2">
              <div
                className="h-full rounded-full"
                style={{ width: `${sched.progressPct}%`, background: 'var(--positive)' }}
              />
            </div>
          </div>

          {/* Key figures */}
          <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
            <StatTile
              label={t('loan.paidPrincipal')}
              money
              value={formatEur(sched.paidPrincipal)}
              valueClass="text-positive"
            />
            <StatTile
              label={t('loan.paidInterest')}
              money
              value={formatEur(sched.paidInterest)}
              valueClass="text-negative"
            />
            <StatTile
              label={t('loan.totalInterest')}
              money
              value={formatEur(sched.totalInterest)}
            />
          </div>

          {/* Two charts side by side to keep the loan detail compact */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Yearly principal vs interest: shows the shift from interest-heavy to principal-heavy */}
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('loan.splitChart')}
              </p>
              <ChartFrame
                className="h-50"
                name={t('loan.splitChart')}
                data={seriesData(
                  yearly,
                  { name: t('common:chart.year'), label: (p) => year(p.date) },
                  [
                    { name: t('loan.capital'), value: (p) => p.capital, format: wholeEur },
                    { name: t('loan.interest'), value: (p) => p.interest, format: wholeEur },
                  ],
                )}
              >
                <BarChart data={yearly} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
                  <CartesianGrid {...GRID} />
                  <XAxis dataKey="date" tickFormatter={year} tick={AXIS_TICK} minTickGap={32} />
                  <YAxis
                    tickFormatter={(v: number) => pf.axis(eur0(v))}
                    tick={AXIS_TICK}
                    width={48}
                  />
                  <Tooltip
                    isAnimationActive={false}
                    content={<ChartTooltip />}
                    labelFormatter={(l) => year(String(l))}
                    formatter={(v, n) => [
                      formatEur(chartNumber(v)),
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
              </ChartFrame>
            </div>

            {/* Remaining balance over time */}
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('loan.balanceChart')}
              </p>
              <ChartFrame
                className="h-50"
                name={t('loan.balanceChart')}
                data={seriesData(sched.points, BY_DATE, [
                  { name: t('loan.modelled'), value: (p) => p.balance, format: wholeEur },
                ])}
              >
                <AreaChart data={sched.points} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
                  <defs>
                    <linearGradient id="reBal" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--c-real-estate)" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="var(--c-real-estate)" stopOpacity={0.03} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid {...GRID} />
                  <XAxis dataKey="date" tickFormatter={year} tick={AXIS_TICK} minTickGap={32} />
                  <YAxis
                    tickFormatter={(v: number) => pf.axis(eur0(v))}
                    tick={AXIS_TICK}
                    width={48}
                  />
                  <Tooltip
                    isAnimationActive={false}
                    content={<ChartTooltip />}
                    labelFormatter={(l) => formatDate(String(l))}
                    formatter={(v) => [formatEur(chartNumber(v)), t('loan.modelled')]}
                  />
                  <ReferenceLine
                    x={sched.points.find((p) => year(p.date) === todayYear)?.date}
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
              </ChartFrame>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function formatRate(rate: number): string {
  return formatNumber(rate, { decimals: 2 });
}
