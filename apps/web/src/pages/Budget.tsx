import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  Sankey,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Link } from 'react-router';
import { api } from '../lib/api';
import type { AccountRow } from '../lib/accounts';
import { projectBalance } from '../lib/forecast';
import { qk } from '../lib/queryKeys';
import { AXIS, eurAxis, GRID } from '../lib/chart';
import { Button, Card, Chip, EmptyState, Select } from '../components/ui';
import { RowIconButton } from '../components/RowIconButton';
import { IconCaretUp, IconClose } from '../components/icons';
import { clsx } from 'clsx';
import { InfoDot } from '../components/HoverCard';
import { LoadError } from '../components/LoadError';
import { SankeyTooltip } from '../components/SankeyTooltip';
import {
  chartNumber,
  formatEur,
  formatNumber,
  formatPercent,
  pctSign,
  signClass,
} from '../lib/format';
import { Money, MoneyText, usePrivacyFormat } from '../lib/privacy';
import {
  amountRatio,
  apportionPercents,
  chargeCost,
  monthsBefore,
  compareAmounts,
  subtractAmounts,
  sumAmounts,
} from '@badlen/shared';
import { operationsListHref } from '../lib/operationsHref';
import { colourNodes, type NodeKind } from '../lib/assetClasses';
import { spendColor } from '../lib/categoryTree';
import { useUiLocale } from '../lib/useUiLocale';
import { ChartFrame } from '../components/ChartFrame';
import { ChartTooltip } from '../components/ChartTooltip';
import { useMonthTick } from '../components/analytics/chartKit';
import { WindowSelect } from '../components/WindowSelect';
import { windowLabelsLong } from '../lib/windows';
import { formatMonthYear } from '../lib/goalDates';
import type { Period } from '../lib/period';
import { useUrlPeriod } from '../lib/urlState';
import { flowsData, seriesData, wholeEur } from '../lib/chartData';

/**
 * The periods this screen offers, and how many months each one spans.
 *
 * Its own four and not the ten of the shared selector: a day and a week say nothing about
 * a budget, and six months, which no other screen has, says a great deal here. The span is
 * read twice — the trend block below follows it, and the selector names the day it reaches
 * back to.
 */
const BUDGET_WINDOW_MONTHS = { '1m': 1, '3m': 3, '6m': 6, '1y': 12 } as const;
type BudgetWindow = keyof typeof BUDGET_WINDOW_MONTHS;
const BUDGET_WINDOWS = Object.keys(BUDGET_WINDOW_MONTHS) as BudgetWindow[];
const BUDGET_DEFAULT: Period<BudgetWindow> = { kind: 'window', window: '1m' };

/** The box the month-alignment chip sits in, drawn at the 34px of the pickers beside it. */
const FRAME =
  'flex gap-1 rounded-[var(--radius-sm)] field-border control-fill border bg-surface p-1';

// How many months of history the trend block draws for each period.
//
// It follows the selector, but only down to a floor: a handful of points does not read as
// a direction, so asking for less than the floor still draws the floor. That is why the
// block can look like it ignored the period, and why it names the span it is showing.
//
// A custom period is not on this scale at all: it can be a fortnight or a decade, so it
// keeps a fixed span, and says that too.
const TREND_FLOOR_MONTHS = 6;
const TREND_CUSTOM_MONTHS = 24;

/** The trend span for a period, and whether the floor or the custom rule set it. */
function trendSpan(p: Period<BudgetWindow>): {
  months: number;
  reason: 'follows' | 'floor' | 'custom';
} {
  if (p.kind === 'range') return { months: TREND_CUSTOM_MONTHS, reason: 'custom' };
  const asked = BUDGET_WINDOW_MONTHS[p.window];
  return asked < TREND_FLOOR_MONTHS
    ? { months: TREND_FLOOR_MONTHS, reason: 'floor' }
    : { months: asked, reason: 'follows' };
}

/**
 * The second reading of one side of the flow: the same money per month, and the gap between
 * that and the last month of the period. Both are decimal strings the API divided and
 * subtracted; nothing here does arithmetic on an amount.
 */
interface AverageRow {
  perMonth: string;
  delta: string;
}

interface BudgetData {
  period: { start: string; end: string };
  accounts: { id: string; name: string; institution: string | null }[];
  accountId: string | null;
  income: string;
  expenses: string;
  available: string;
  savingsRate: number;
  /** Absent below a month, where a month divided by a month is the total above it. */
  averaging: { months: string; income: AverageRow | null; expenses: AverageRow | null } | null;
  expensesByCategory: {
    category: string;
    categoryId: string | null;
    seedKey: string | null;
    amount: string;
    children: { category: string; categoryId: string; amount: string }[];
  }[];
  incomeBySource: { label: string; amount: string }[];
  /** Read over the history ending with the period, never over the window it spans. `amount` is one charge. */
  recurring: {
    label: string;
    amount: string;
    cycle: number;
    perYear: number;
    previous?: string;
    /** The reader said it is no commitment: listed to be restored, counted in no total. */
    dismissed?: boolean;
    kind: 'expense';
  }[];
  /** Every label the reader dismissed, on any account: what a change to the list starts from. */
  dismissedRecurring: string[];
  upcoming: { date: string; label: string; amount: string; cycle: number }[];
  dailyVariable: string;
  sankey: {
    nodes: { name: string; kind: NodeKind; categoryId?: string | null; seedKey?: string | null }[];
    links: { source: number; target: number; value: number }[];
  };
}

export function Budget() {
  const { t } = useTranslation('pages');
  const [period, setPeriod] = useUrlPeriod(BUDGET_WINDOWS, BUDGET_DEFAULT);
  const [accountId, setAccountId] = useState('all');
  const [monthAligned, setMonthAligned] = useState(false);

  const range = period.kind === 'range' ? period : null;
  const win = period.kind === 'window' ? period.window : 'custom';

  // The synthetic buckets this page draws are named by the API in the language of the
  // request, read off the header. The key carries the language so a switch refetches them;
  // the URL cannot, since BudgetQueryDto would reject `lang`.
  const lang = useUiLocale();
  const budgetKey = qk.budget(
    win,
    accountId,
    monthAligned,
    range?.from ?? '',
    range?.to ?? '',
    lang,
  );
  const { data, isError, isLoading, isFetching, refetch } = useQuery({
    queryKey: budgetKey,
    queryFn: () => {
      const params = new URLSearchParams({ window: win });
      if (accountId !== 'all') params.set('accountId', accountId);
      if (monthAligned) params.set('monthAligned', 'true');
      if (range) {
        params.set('start', range.from);
        params.set('end', range.to);
      }
      return api.get<BudgetData>(`/budget?${params.toString()}`);
    },
    placeholderData: keepPreviousData,
  });

  const span = trendSpan(period);
  const { data: series } = useQuery({
    // The span is in the key: without it the cached two-year answer was reused for
    // every period, which is how the block came to be unable to follow the selector.
    // The account is in it for the same reason, and because the block draws the same
    // months the cards above it total: both narrow to the selected account or neither
    // does, or the two blocks contradict each other on one screen.
    queryKey: qk.budget('series', span.months, accountId),
    queryFn: () => {
      const params = new URLSearchParams({ months: String(span.months) });
      if (accountId !== 'all') params.set('accountId', accountId);
      return api.get<{ month: string; income: number; expenses: number; savingsRate: number }[]>(
        `/budget/series?${params.toString()}`,
      );
    },
    placeholderData: keepPreviousData,
  });

  /** The operations of the period on screen, on the account on screen, narrowed as given. */
  const ledgerLink = useMemo<LedgerLink | null>(() => {
    if (!data) return null;
    const base = {
      from: data.period.start,
      to: data.period.end,
      accountId: accountId === 'all' ? '' : accountId,
    };
    return {
      // The same read as the overview's ring: what a top-level row sums, and nothing else.
      category: (categoryId) => operationsListHref({ ...base, spending: categoryId ?? 'none' }),
      sub: (categoryId) => operationsListHref({ ...base, categoryId, direction: 'out' }),
    };
  }, [data, accountId]);

  const accountOptions = useMemo(() => {
    const list = data?.accounts ?? [];
    return [
      { value: 'all', label: t('budget.allAccounts') },
      ...list.map((a) => ({
        value: a.id,
        label: a.institution ? `${a.name} · ${a.institution}` : a.name,
      })),
    ];
  }, [data?.accounts, t]);

  /** No current account at all: nothing this page reads exists yet. */
  const blank = !isLoading && data != null && data.accounts.length === 0;

  const long = windowLabelsLong();
  const now = new Date();
  const budgetWindows = BUDGET_WINDOWS.map((w) => {
    const months = BUDGET_WINDOW_MONTHS[w];
    const name = w === '6m' ? t('budget.window.sixMonths') : long[w];
    // The chip snaps the period to N calendar months ending with the current one, as the
    // API does, so the entry names the month it starts in instead of keeping a rolling
    // length that no longer describes the figures.
    const alignedStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1),
    );
    return {
      window: w,
      label: monthAligned
        ? t('budget.alignedSpan', { label: name, month: formatMonthYear(alignedStart) })
        : name,
      // The day after, as the API starts its rolling windows.
      start: monthAligned
        ? alignedStart
        : new Date(monthsBefore(now, months).getTime() + 86_400_000),
    };
  });

  const pf = usePrivacyFormat();
  const income = Number(data?.income ?? 0);
  const expenses = Number(data?.expenses ?? 0);
  const available = Number(data?.available ?? 0);
  const savingsRate = data?.savingsRate ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('budget.title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('budget.subtitle')}</p>
      </div>

      {/* Controls. Not drawn before the first current account: a window picker, an
          account picker holding only "all accounts" and a month-alignment switch all
          narrow down a set that does not exist yet. */}
      {!blank && (
        <div className="flex flex-wrap items-center gap-3">
          {/* First of a page-level row and not last in a card header, so the panel hangs
              from its left edge: see the note in `WindowSelect`. */}
          <WindowSelect period={period} onChange={setPeriod} windows={budgetWindows} align="left" />
          <Select
            value={accountId}
            onChange={setAccountId}
            options={accountOptions}
            ariaLabel={t('budget.accountLabel')}
          />
          {/* A frame of its own, and `p-1` and not the `p-0.5` a chip frame usually takes:
              a word chip is 24px, and the four extra pixels are what put it at the 34px
              every other control on this line is drawn at. A switch rather than one answer
              among several, which `aria-pressed` is what says out loud. */}
          <div className={FRAME}>
            <Chip
              active={monthAligned}
              aria-pressed={monthAligned}
              onClick={() => setMonthAligned((v) => !v)}
            >
              {t('budget.monthAligned')}
            </Chip>
          </div>
        </div>
      )}

      {isError && !data ? (
        <LoadError onRetry={() => void refetch()} retrying={isFetching} />
      ) : isLoading || !data ? (
        <p className="text-sm text-ink-faint">{t('budget.loading')}</p>
      ) : blank ? (
        /* "Aucun compte courant." was the whole of this page for a new reader: a
           four-word dead end saying what is missing and neither what the page does
           nor where to get it. */
        <EmptyState
          title={t('budget.blank.title')}
          help={t('budget.blank.help')}
          action={
            <Link to="/ajouter/courant">
              <Button>{t('budget.blank.cta')}</Button>
            </Link>
          }
          footnote={t('budget.blank.footnote')}
        />
      ) : (
        <>
          {/* Stat row */}
          <Card className="animate-rise">
            {/* Four across only from lg. The break was at md, where the columns are 140 px
             * and a `text-2xl` amount wants 151: `-2 384,00 €` lost its € sign on a tablet
             * in portrait, measurably, by 11 px. Two across there is 296 px each. */}
            <div className="grid grid-cols-4 gap-4 max-lg:grid-cols-2">
              <Figure
                label={t('budget.stat.income')}
                money
                value={formatEur(income)}
                className="text-positive"
                sub={<AverageNote row={data.averaging?.income ?? null} />}
              />
              <Figure
                label={t('budget.stat.expenses')}
                money
                value={formatEur(-expenses)}
                className="text-negative"
                sub={<AverageNote row={data.averaging?.expenses ?? null} />}
              />
              <Figure
                label={t('budget.stat.available')}
                money
                value={formatEur(available)}
                className={signClass(available)}
              />
              <Figure
                label={t('budget.stat.savingsRate')}
                value={`${savingsRate}${pctSign()}`}
                className={signClass(savingsRate)}
              />
            </div>
            {/* What the per-month figures above were divided by stays on screen; what an
                unfinished month counts for is behind the mark. Both change the answer
                enough that a reader who disagrees needs to be able to reach them. */}
            {data.averaging && (
              <p className="mt-4 flex items-baseline gap-1 text-xs leading-relaxed text-ink-faint">
                {t('budget.average.rule', {
                  months: formatNumber(Number(data.averaging.months), { decimals: 1 }),
                })}
                <InfoDot text={t('budget.average.partialMonth')} />
              </p>
            )}
          </Card>

          {/* Summary sentence */}
          <p className="text-sm leading-relaxed text-ink-soft">
            <Trans
              t={t}
              i18nKey="budget.summary"
              values={{
                income: pf.amount(formatEur(income)),
                expenses: pf.amount(formatEur(expenses)),
                available: pf.amount(formatEur(available)),
                rate: `${savingsRate}${pctSign()}`,
              }}
              components={[
                <b className="tnum text-ink" />,
                <b className="tnum text-ink" />,
                <b className={`tnum ${signClass(available)}`} />,
                <b className="text-ink" />,
              ]}
            />
          </p>

          <SankeyCard sankey={data.sankey} link={ledgerLink} />

          <div className="grid grid-cols-2 items-start gap-6 max-lg:grid-cols-1">
            <DistributionCard
              items={data.expensesByCategory}
              link={ledgerLink}
              total={data.expenses}
              months={period.kind === 'window' ? BUDGET_WINDOW_MONTHS[period.window] : null}
            />
            <RecurringCard
              items={data.recurring}
              dismissed={data.dismissedRecurring}
              queryKey={budgetKey}
            />
          </div>

          <ForecastCard
            upcoming={data.upcoming}
            dailyVariable={Number(data.dailyVariable)}
            accountId={accountId}
          />

          {series && series.length > 0 && <TrendsCard series={series} span={span} />}
        </>
      )}
    </div>
  );
}

const FORECAST_SPANS = [30, 60, 90] as const;

function ForecastCard({
  upcoming,
  dailyVariable,
  accountId,
}: {
  upcoming: BudgetData['upcoming'];
  dailyVariable: number;
  accountId: string;
}) {
  const { t } = useTranslation('pages');
  const pf = usePrivacyFormat();
  const lang = useUiLocale();
  const [days, setDays] = useState<(typeof FORECAST_SPANS)[number]>(30);
  const accounts = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  if (!accounts.data) return null;
  const scoped = accounts.data.filter(
    (a) => a.type === 'checking' && !a.archived && (accountId === 'all' || a.id === accountId),
  );
  const start = scoped.reduce((sum, a) => sum + Number(a.valueEur), 0);
  const { points, items, low, last } = projectBalance(upcoming, dailyVariable, start, days);
  const fmtDay = (iso: string) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR', {
      day: 'numeric',
      month: 'short',
    });
  const ins = items.filter((u) => Number(u.amount) > 0).reduce((s, u) => s + Number(u.amount), 0);
  const outs =
    items.filter((u) => Number(u.amount) < 0).reduce((s, u) => s + Number(u.amount), 0) -
    dailyVariable * days;
  return (
    <Card className="animate-rise @container" id="forecast">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg tracking-tight">
            {t('budget.forecast.title', { count: days })}
          </h2>
          <p className="mt-1 text-xs text-ink-faint">
            <MoneyText>{t('budget.forecast.span', { daily: formatEur(dailyVariable) })}</MoneyText>
          </p>
        </div>
        <div className="flex gap-1" role="group" aria-label={t('budget.forecast.horizon')}>
          {FORECAST_SPANS.map((d) => (
            <Chip key={d} active={d === days} aria-pressed={d === days} onClick={() => setDays(d)}>
              {t('budget.forecast.days', { count: d })}
            </Chip>
          ))}
        </div>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-4 max-md:grid-cols-1">
        <Figure
          label={t('budget.forecast.today')}
          money
          value={formatEur(start)}
          className="text-ink"
        />
        <Figure
          label={t('budget.forecast.low')}
          money
          value={formatEur(low.balance)}
          className={low.balance < 0 ? 'text-negative' : 'text-ink'}
          sub={
            <span className="text-xs text-ink-faint">
              {t('budget.forecast.on', { day: fmtDay(low.day) })}
            </span>
          }
        />
        <Figure
          label={t('budget.forecast.end', { count: days })}
          money
          value={formatEur(last.balance)}
          className={signClass(last.balance - start)}
          sub={
            <span className="text-xs text-ink-faint">
              <MoneyText>
                {t('budget.forecast.flows', { ins: formatEur(ins), outs: formatEur(-outs) })}
              </MoneyText>
            </span>
          }
        />
      </div>
      <ChartFrame
        className="mt-4 h-48"
        name={t('budget.forecast.chart')}
        data={seriesData(points, { name: t('common:chart.month'), label: (p) => fmtDay(p.day) }, [
          { name: t('budget.forecast.balance'), value: (p) => p.balance, format: wholeEur },
        ])}
      >
        <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <defs>
            <linearGradient id="bd-fc" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.24} />
              <stop offset="100%" stopColor="var(--brand)" stopOpacity={0.03} />
            </linearGradient>
          </defs>
          <CartesianGrid {...GRID} />
          <XAxis dataKey="day" {...AXIS} minTickGap={36} tickFormatter={fmtDay} />
          <YAxis {...eurAxis(pf, 52)} />
          <ReferenceLine y={0} stroke="var(--negative)" strokeDasharray="4 4" />
          <Tooltip
            isAnimationActive={false}
            content={<ChartTooltip />}
            labelFormatter={(l) => fmtDay(String(l))}
            formatter={(v) => [formatEur(chartNumber(v)), t('budget.forecast.balance')]}
          />
          <Area
            type="linear"
            dataKey="balance"
            stroke="var(--brand)"
            strokeWidth={2}
            fill="url(#bd-fc)"
            isAnimationActive={false}
          />
          <ReferenceDot
            x={low.day}
            y={low.balance}
            r={4}
            fill="var(--brand)"
            stroke="var(--surface)"
          />
        </AreaChart>
      </ChartFrame>
      {items.length === 0 ? (
        <p className="py-4 text-sm text-ink-faint">{t('budget.forecast.empty')}</p>
      ) : (
        <ul className="mt-4 divide-y divide-line text-sm @lg:columns-2 @lg:gap-8 @lg:divide-y-0">
          {items.map((u, k) => (
            <li
              key={`${u.date}-${u.label}-${k}`}
              className="flex items-baseline gap-3 break-inside-avoid py-1.5 @lg:border-b @lg:border-line"
            >
              <span className="w-14 shrink-0 text-xs tnum text-ink-faint">{fmtDay(u.date)}</span>
              <span className="min-w-0 flex-1 truncate text-ink">{u.label}</span>
              <span className={clsx('whitespace-nowrap tnum', signClass(Number(u.amount)))}>
                <Money>{formatEur(Number(u.amount))}</Money>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Monthly trends: income vs expenses (euros) and savings rate (percent). Two
 *  charts because the scales differ (no dual axis). */
function TrendsCard({
  series,
  span,
}: {
  series: { month: string; income: number; expenses: number; savingsRate: number }[];
  span: { months: number; reason: 'follows' | 'floor' | 'custom' };
}) {
  const { t } = useTranslation('pages');
  const pf = usePrivacyFormat();
  const tick = useMonthTick();
  const months = { name: t('common:chart.month'), label: (p: { month: string }) => tick(p.month) };
  return (
    <Card className="animate-rise">
      <h2 className="font-display text-lg tracking-tight">{t('budget.trends.title')}</h2>
      {/* The span, always stated. Two of the three wordings also say why the block did
          not follow the chip that was just pressed, which is the whole point of it. */}
      <p className="mt-1 mb-4 text-sm text-ink-soft">
        {t(`budget.trends.span.${span.reason}`, { months: span.months })}
      </p>
      <div className="grid grid-cols-2 gap-6 max-lg:grid-cols-1">
        <div>
          <p className="mb-2 text-xs uppercase tracking-wider text-ink-faint">
            {t('budget.trends.flows')}
          </p>
          <ChartFrame
            className="h-56"
            name={t('budget.trends.flows')}
            data={seriesData(series, months, [
              { name: t('budget.trends.income'), value: (p) => p.income, format: wholeEur },
              { name: t('budget.trends.expenses'), value: (p) => p.expenses, format: wholeEur },
            ])}
          >
            <LineChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <CartesianGrid {...GRID} />
              <XAxis dataKey="month" {...AXIS} minTickGap={28} tickFormatter={tick} />
              <YAxis {...eurAxis(pf, 44)} />
              <Tooltip
                isAnimationActive={false}
                content={<ChartTooltip />}
                labelFormatter={(l) => tick(String(l))}
                formatter={(v, n) => [
                  formatEur(chartNumber(v)),
                  n === 'income' ? t('budget.trends.income') : t('budget.trends.expenses'),
                ]}
              />
              <Line
                type="monotone"
                dataKey="income"
                stroke="var(--positive)"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="expenses"
                stroke="var(--negative)"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ChartFrame>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-soft">
            <li className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ background: 'var(--positive)' }}
              />
              {t('budget.trends.income')}
            </li>
            <li className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ background: 'var(--negative)' }}
              />
              {t('budget.trends.expenses')}
            </li>
          </ul>
        </div>
        <div>
          <p className="mb-2 text-xs uppercase tracking-wider text-ink-faint">
            {t('budget.trends.savingsRate')}
          </p>
          <ChartFrame
            className="h-56"
            name={t('budget.trends.savingsRate')}
            data={seriesData(series, months, [
              {
                name: t('budget.trends.savingsRate'),
                value: (p) => p.savingsRate,
                format: (v) => formatPercent(v),
              },
            ])}
          >
            <AreaChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id="bd-sr" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="var(--brand)" stopOpacity={0.03} />
                </linearGradient>
              </defs>
              <CartesianGrid {...GRID} />
              <XAxis dataKey="month" {...AXIS} minTickGap={28} tickFormatter={tick} />
              <YAxis width={40} {...AXIS} tickFormatter={(v: number) => `${v}${pctSign()}`} />
              <Tooltip
                isAnimationActive={false}
                content={<ChartTooltip />}
                labelFormatter={(l) => tick(String(l))}
                formatter={(v) => [`${chartNumber(v)}${pctSign()}`, t('budget.trends.savingsRate')]}
              />
              <Area
                type="monotone"
                dataKey="savingsRate"
                stroke="var(--brand)"
                strokeWidth={2}
                fill="url(#bd-sr)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ChartFrame>
        </div>
      </div>
    </Card>
  );
}

function Figure({
  label,
  value,
  className,
  money = false,
  sub,
}: {
  label: string;
  value: string;
  className?: string;
  money?: boolean;
  /** A second reading of the same figure, drawn under it. */
  sub?: ReactNode;
}) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wider text-ink-faint">{label}</p>
      <p className={`tnum mt-1 font-display text-2xl tracking-tight ${className ?? ''}`}>
        {money ? <Money>{value}</Money> : value}
      </p>
      {sub}
    </div>
  );
}

/**
 * The same flow read per month, under the total for the period.
 *
 * A total over three months does not say whether the reader is living above or below
 * their means, because it is compared to nothing. The per-month figure is comparable
 * to the month they have just lived, so the gap to that month is drawn with it: an
 * arrow for the direction, the amount for the size, and no arithmetic left to do.
 *
 * The arrow is not coloured. Above the last month is good news on the inflow side and
 * bad news on the outflow side, and a green or a red here would assert one of those on
 * a figure that is only ever both.
 */
function AverageNote({ row }: { row: AverageRow | null }) {
  const { t } = useTranslation('pages');
  if (!row) return null;
  // The sign is read off the string: the magnitude is an amount, and an amount does
  // not pass through Number() on its way to a formatter.
  const below = row.delta.startsWith('-');
  const gap = below ? row.delta.slice(1) : row.delta;
  return (
    <>
      <p className="tnum mt-1.5 text-xs text-ink-soft">
        <MoneyText>{t('budget.average.perMonth', { amount: formatEur(row.perMonth) })}</MoneyText>
      </p>
      {gap !== '0.00' && (
        <p className="mt-0.5 text-xs text-ink-faint">
          <MoneyText>
            {t(below ? 'budget.average.lastAbove' : 'budget.average.lastBelow', {
              amount: formatEur(gap),
            })}
          </MoneyText>
        </p>
      )}
    </>
  );
}

/** Where a row or a node of the budget leads: the ledger, filtered to what it adds up. */
interface LedgerLink {
  category: (categoryId: string | null) => string;
  sub: (categoryId: string) => string;
}

function SankeyCard({ sankey, link }: { sankey: BudgetData['sankey']; link: LedgerLink | null }) {
  const { t } = useTranslation('pages');
  const data = useMemo(() => ({ nodes: colourNodes(sankey.nodes), links: sankey.links }), [sankey]);
  const scroller = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  // A phone would open on the income column; open it on the budget's split instead, once.
  const showBudget = useCallback((node: SVGTextElement | null) => {
    const box = scroller.current;
    if (!node || !box || placed.current) return;
    placed.current = true;
    box.scrollLeft += node.getBoundingClientRect().left - box.getBoundingClientRect().left - 4;
  }, []);
  return (
    <Card className="animate-rise @container">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('budget.cashflow')}</h2>
      {/* Under 40rem one column's labels run into the next, so a phone scrolls it sideways. */}
      <div
        ref={scroller}
        className="overflow-x-auto"
        tabIndex={0}
        role="region"
        aria-label={t('budget.cashflow')}
      >
        {sankey.links.length > 0 ? (
          <ChartFrame
            className="h-96 min-w-[40rem] bg-surface"
            name={t('budget.cashflow')}
            data={flowsData(sankey.nodes, sankey.links, wholeEur)}
          >
            <Sankey
              data={data}
              nodePadding={24}
              nodeWidth={12}
              sort={false}
              linkCurvature={0.5}
              margin={{ top: 10, right: 10, bottom: 10, left: sankeyLeftMargin(sankey) }}
              node={<SankeyNode onBudget={showBudget} hrefOf={link?.category} />}
              link={<SankeyLink />}
            >
              <Tooltip isAnimationActive={false} content={<SankeyTooltip />} />
            </Sankey>
          </ChartFrame>
        ) : (
          <p className="grid h-96 min-w-[40rem] place-items-center bg-surface text-sm text-ink-faint">
            {t('budget.notEnoughData')}
          </p>
        )}
      </div>
      {sankey.links.length > 0 && (
        <p className="mt-2 text-xs text-ink-faint @[40rem]:hidden">{t('budget.cashflowScroll')}</p>
      )}
    </Card>
  );
}

/** A whole percentage; a row too small to round to 1 is still not nothing. */
const shareLabel = (pct: number) => `${pct === 0 ? '<\u202f1' : pct}${pctSign()}`;

function DistributionCard({
  items,
  total,
  months,
  link,
}: {
  items: BudgetData['expensesByCategory'];
  total: string;
  /** The window's length, or null on a custom range. */
  months: number | null;
  link: LedgerLink | null;
}) {
  const { t } = useTranslation('pages');
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const shares = apportionPercents(
    items.map((it) => (amountRatio(it.amount, total, 4) ?? 0) * 100),
    0,
  );
  const toggle = (key: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return (
    <Card className="animate-rise">
      <h2 className="font-display text-lg tracking-tight">{t('budget.expensesDistribution')}</h2>
      <p className="mb-4 mt-1 text-xs text-ink-faint">
        {months === null
          ? t('budget.distribution.custom')
          : t('budget.distribution.window', { count: months })}
      </p>
      {items.length === 0 ? (
        <p className="py-4 text-sm text-ink-faint">{t('budget.noExpenses')}</p>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-4 gap-y-3">
          {items.map((it, i) => {
            const key = it.categoryId ?? 'none';
            const expanded = open.has(key);
            // What sits on the category itself, apart from its sub-categories.
            const own = subtractAmounts(it.amount, sumAmounts(it.children.map((c) => c.amount)));
            const showOwn = it.children.length > 0 && compareAmounts(own, '0.005') > 0;
            return (
              <li
                key={it.category}
                className="col-span-full grid grid-cols-subgrid items-baseline gap-y-1.5 text-sm"
              >
                {/* The button is as tall as the name's line plus its touch padding, so top
                    alignment centres the chevron on the name's first line. */}
                <span className="flex min-w-0 items-baseline gap-1">
                  {it.children.length > 0 && (
                    <button
                      type="button"
                      onClick={() => toggle(key)}
                      aria-expanded={expanded}
                      aria-label={t('budget.distribution.subCategories', { name: it.category })}
                      className="-ml-1 grid h-5 w-5 shrink-0 self-start place-items-center rounded text-ink-faint hover:text-ink pointer-coarse:h-9 pointer-coarse:w-9"
                    >
                      <IconCaretUp
                        width={14}
                        height={14}
                        className={clsx('transition-transform', !expanded && 'rotate-180')}
                      />
                    </button>
                  )}
                  {link ? (
                    <Link
                      to={link.category(it.categoryId)}
                      className="min-w-0 text-ink hover:text-brand hover:underline pointer-coarse:py-2"
                    >
                      {it.category}
                    </Link>
                  ) : (
                    <span className="min-w-0 text-ink">{it.category}</span>
                  )}
                </span>
                <span className="text-right text-xs text-ink-faint">{shareLabel(shares[i]!)}</span>
                <span className="whitespace-nowrap text-right tnum text-ink-soft">
                  <Money>{formatEur(it.amount)}</Money>
                </span>
                <div className="col-span-full h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.max(shares[i]!, 1)}%`, background: spendColor(it) }}
                  />
                </div>
                {expanded && (
                  <ul className="col-span-full grid grid-cols-subgrid gap-y-1.5 border-l border-line pl-3 text-xs">
                    {it.children.map((c) => (
                      <li
                        key={c.categoryId}
                        className="col-span-full grid grid-cols-subgrid items-baseline"
                      >
                        {link ? (
                          <Link
                            to={link.sub(c.categoryId)}
                            className="min-w-0 text-ink-soft hover:text-brand hover:underline pointer-coarse:py-2"
                          >
                            {c.category}
                          </Link>
                        ) : (
                          <span className="min-w-0 text-ink-soft">{c.category}</span>
                        )}
                        <span className="text-right text-ink-faint">
                          {shareLabel(
                            apportionPercents(
                              [(amountRatio(c.amount, total, 4) ?? 0) * 100],
                              0,
                            )[0]!,
                          )}
                        </span>
                        <span className="whitespace-nowrap text-right tnum text-ink-soft">
                          <Money>{formatEur(c.amount)}</Money>
                        </span>
                      </li>
                    ))}
                    {showOwn && (
                      <li className="col-span-full grid grid-cols-subgrid text-ink-faint">
                        <span className="min-w-0">
                          {t('budget.distribution.onCategory', { name: it.category })}
                        </span>
                        <span />
                        <span className="whitespace-nowrap text-right tnum">
                          <Money>{formatEur(own)}</Money>
                        </span>
                      </li>
                    )}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function RecurringCard({
  items: all,
  dismissed,
  queryKey,
}: {
  items: BudgetData['recurring'];
  dismissed: string[];
  queryKey: readonly unknown[];
}) {
  const { t } = useTranslation('pages');
  const qc = useQueryClient();
  // The last label moved, and which way: the line that says so carries the undo.
  const [moved, setMoved] = useState<{ label: string; back: boolean } | null>(null);
  const [showGone, setShowGone] = useState(false);
  // The pressed row is gone: the focus goes to the undo, or after a restore to the title.
  const undoRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (moved) (moved.back ? titleRef : undoRef).current?.focus();
  }, [moved]);
  const save = useMutation({
    mutationFn: (labels: string[]) =>
      api.patch('/auth/me/preferences', { dismissedRecurring: labels }),
    // The row leaves the list and the total on the press; the refetch then reorders the rest.
    onMutate: (labels) =>
      qc.setQueryData<BudgetData>(
        queryKey,
        (d) =>
          d && {
            ...d,
            dismissedRecurring: labels,
            recurring: d.recurring.map((r) => ({ ...r, dismissed: labels.includes(r.label) })),
          },
      ),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.budget() }),
  });
  // Not `disabled`: that would drop the focus, and a press while one is in flight would
  // write a list that misses it.
  const move = (label: string, back: boolean) => {
    if (save.isPending) return;
    save.mutate(back ? dismissed.filter((l) => l !== label) : [...dismissed, label]);
    setMoved({ label, back });
  };
  const items = all.filter((it) => !it.dismissed);
  const gone = all.filter((it) => it.dismissed);
  const costs = items.map((it) => chargeCost(it.amount, it.perYear));
  const total = {
    month: sumAmounts(costs.map((c) => c.month)),
    year: sumAmounts(costs.map((c) => c.year)),
  };
  const shares = apportionPercents(
    costs.map((c) => (amountRatio(c.year, total.year, 4) ?? 0) * 100),
    0,
  );
  // The cycle most charges share is said once above the list; a row repeats it only when it differs.
  const cycles = new Map<number, number>();
  for (const it of items) cycles.set(it.cycle, (cycles.get(it.cycle) ?? 0) + 1);
  const usual = [...cycles].sort((a, b) => b[1] - a[1])[0]?.[0];
  const allUsual = items.every((it) => it.cycle === usual);
  const every = (n: number) =>
    t(
      n === 0
        ? 'budget.recurring.weekly'
        : n === 1
          ? 'budget.recurring.monthly'
          : n === 12
            ? 'budget.recurring.yearly'
            : 'budget.recurring.every',
      { n },
    );
  // Under a row's name: one charge and its cadence when that is not the usual one, and
  // the price before a recent change.
  const notes = items.map((it) => {
    // A cycle of 0 is a week.
    const plain = it.perYear === (it.cycle ? 12 / it.cycle : 52);
    return [
      (it.cycle !== usual || !plain) &&
        `${formatEur(it.amount)} ${plain ? every(it.cycle) : t('budget.recurring.times', { count: it.perYear })}`,
      it.previous && t('budget.recurring.previous', { amount: formatEur(it.previous) }),
    ]
      .filter(Boolean)
      .join(', ');
  });
  const head = 'text-xs font-medium uppercase tracking-wider text-ink-faint';
  return (
    <Card className="animate-rise @container">
      <h2 ref={titleRef} tabIndex={-1} className="font-display text-lg tracking-tight">
        {t('budget.recurring.title')}
      </h2>
      {/* The one thing the reader cannot guess: this card does not follow the window
          chips above it, because a month of history cannot show a cadence. */}
      <p className="mb-4 mt-1 text-xs text-ink-faint">
        {t('budget.recurring.span')}
        {usual !== undefined &&
          ` ${t(allUsual ? 'budget.recurring.usualAll' : 'budget.recurring.usual', { every: every(usual) })}`}
      </p>
      {items.length === 0 ? (
        <p className="py-4 text-sm text-ink-faint">{t('budget.recurring.empty')}</p>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-4 @md:grid-cols-[minmax(0,auto)_minmax(4rem,1fr)_auto_auto_auto]">
          {/* Narrow, the year sits under the month in the same column, and so do their headings. */}
          <div className="col-span-full grid grid-cols-subgrid pb-1 text-right" aria-hidden>
            <span className={`hidden text-left @md:col-start-2 @md:row-start-1 @md:block ${head}`}>
              {t('budget.recurring.share')}
            </span>
            <span className={`col-start-2 row-start-1 @md:col-start-3 ${head}`}>
              {t('budget.recurring.perMonth')}
            </span>
            <span className={`col-start-2 row-start-2 @md:col-start-4 @md:row-start-1 ${head}`}>
              {t('budget.recurring.perYear')}
            </span>
          </div>
          <ul className="col-span-full grid grid-cols-subgrid divide-y divide-line">
            {items.map((it, i) => (
              <li
                key={it.label}
                className="col-span-full grid grid-cols-subgrid items-center gap-y-1 py-2.5 text-sm"
              >
                <span className="col-start-1 row-start-1 min-w-0 text-ink">
                  {it.label}
                  {notes[i] && (
                    <span className="block text-xs text-ink-faint">
                      <MoneyText>{notes[i]}</MoneyText>
                    </span>
                  )}
                </span>
                <div className="col-start-1 row-start-2 flex items-center gap-2 @md:col-start-2 @md:row-start-1">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${Math.max(shares[i]!, 1)}%`, background: 'var(--brand)' }}
                    />
                  </div>
                  <span className="w-10 shrink-0 text-right text-xs text-ink-faint">
                    {shareLabel(shares[i]!)}
                    <span className="sr-only"> {t('budget.recurring.share')}</span>
                  </span>
                </div>
                <span className="col-start-2 row-start-1 whitespace-nowrap text-right tnum text-ink @md:col-start-3">
                  <Money>{formatEur(costs[i]!.month)}</Money>
                  <span className="sr-only"> {t('budget.recurring.perMonth')}</span>
                </span>
                <span className="col-start-2 row-start-2 whitespace-nowrap text-right text-xs tnum text-ink-soft @md:col-start-4 @md:row-start-1 @md:text-sm">
                  <Money>{formatEur(costs[i]!.year)}</Money>
                  <span className="sr-only"> {t('budget.recurring.perYear')}</span>
                </span>
                <span className="col-start-3 row-span-2 row-start-1 -mx-2 -my-2 @md:col-start-5 @md:row-span-1">
                  <RowIconButton
                    label={t('budget.recurring.dismiss', { label: it.label })}
                    title={t('budget.recurring.dismissTitle')}
                    onClick={() => move(it.label, false)}
                  >
                    <IconClose width={16} height={16} />
                  </RowIconButton>
                </span>
              </li>
            ))}
            <li className="col-span-full grid grid-cols-subgrid items-center gap-y-1 py-2.5 text-sm font-medium">
              <span className="col-start-1 row-start-1 text-ink">
                {t('budget.recurring.total')}
              </span>
              <span className="col-start-2 row-start-1 whitespace-nowrap text-right tnum text-ink @md:col-start-3">
                <Money>{formatEur(total.month)}</Money>
                <span className="sr-only"> {t('budget.recurring.perMonth')}</span>
              </span>
              <span className="col-start-2 row-start-2 whitespace-nowrap text-right text-xs tnum text-ink-soft @md:col-start-4 @md:row-start-1 @md:text-sm">
                <Money>{formatEur(total.year)}</Money>
                <span className="sr-only"> {t('budget.recurring.perYear')}</span>
              </span>
            </li>
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-soft">
        <p role="status" className="not-empty:mt-3">
          {save.isError
            ? t('common:actionError')
            : moved &&
              t(moved.back ? 'budget.recurring.restoredSay' : 'budget.recurring.dismissedSay', {
                label: moved.label,
              })}
        </p>
        {moved && !moved.back && !save.isError && (
          <Button
            ref={undoRef}
            variant="ghost"
            size="sm"
            className="-ml-3 mt-3"
            onClick={() => move(moved.label, true)}
          >
            {t('budget.recurring.undo')}
          </Button>
        )}
      </div>
      {gone.length > 0 && (
        <div className="mt-3">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-3"
            aria-expanded={showGone}
            onClick={() => setShowGone((v) => !v)}
          >
            {t('budget.recurring.gone', { count: gone.length })}
          </Button>
          {showGone && (
            <ul className="mt-1 divide-y divide-line text-sm">
              {gone.map((it) => (
                <li key={it.label} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="min-w-0 text-ink-soft">{it.label}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="-mr-3"
                    aria-label={t('budget.recurring.restore', { label: it.label })}
                    onClick={() => move(it.label, true)}
                  >
                    {t('budget.recurring.restoreShort')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}

/* ---- sankey renderers ---- */

/**
 * Every label is drawn to the left of its node, so the first column's labels need that much
 * room before the chart. 0.58 of the font size a glyph, measured in AllocationCard.
 */
export function sankeyLeftMargin({ nodes, links }: BudgetData['sankey']) {
  const widest = nodes.reduce((max, n, i) => {
    if (links.some((l) => l.target === i)) return max;
    const out = links.reduce((sum, l) => (l.source === i ? sum + l.value : sum), 0);
    return Math.max(max, `${n.name} ${formatEur(out, { compact: true })}`.length);
  }, 0);
  return Math.ceil(widest * 11 * 0.58) + 12;
}

interface NodeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: {
    name: string;
    value: number;
    color?: string;
    kind?: NodeKind;
    categoryId?: string | null;
  };
  onBudget?: (node: SVGTextElement | null) => void;
  /** Where an expense node leads; the other kinds lead nowhere. */
  hrefOf?: (categoryId: string | null) => string;
}
function SankeyNode({ x = 0, y = 0, width = 0, height = 0, payload, onBudget, hrefOf }: NodeProps) {
  const color = payload?.color ?? 'var(--c-other)';
  const body = (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={2} fill={color} />
      <text
        ref={payload?.kind === 'budget' ? onBudget : undefined}
        x={x - 6}
        y={y + height / 2}
        textAnchor="end"
        dominantBaseline="middle"
        fontSize={11}
        fill="var(--ink)"
        // A halo in the card's colour: the labels of the last column sit over the ribbons.
        stroke="var(--surface)"
        strokeWidth={3}
        strokeLinejoin="round"
        paintOrder="stroke"
      >
        <tspan fontWeight={500}>{payload?.name}</tspan>
        <tspan fill="var(--ink-soft)">
          {' '}
          <Money>{formatEur(payload?.value ?? 0, { compact: true })}</Money>
        </tspan>
      </text>
    </g>
  );
  if (payload?.kind !== 'expense' || !hrefOf) return body;
  return (
    <Link
      to={hrefOf(payload.categoryId ?? null)}
      className="outline-offset-2 hover:[&_tspan]:underline"
    >
      {body}
    </Link>
  );
}

interface LinkProps {
  sourceX?: number;
  targetX?: number;
  sourceY?: number;
  targetY?: number;
  sourceControlX?: number;
  targetControlX?: number;
  linkWidth?: number;
  payload?: { target: { color?: string } };
}
function SankeyLink({
  sourceX = 0,
  targetX = 0,
  sourceY = 0,
  targetY = 0,
  sourceControlX = 0,
  targetControlX = 0,
  linkWidth = 0,
  payload,
}: LinkProps) {
  const color = payload?.target?.color ?? 'var(--ink-faint)';
  return (
    <path
      d={`M${sourceX},${sourceY} C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`}
      fill="none"
      stroke={color}
      strokeWidth={Math.max(1, linkWidth)}
      strokeOpacity={0.28}
    />
  );
}
