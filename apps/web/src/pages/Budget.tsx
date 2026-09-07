import { useMemo, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Sankey,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Link } from 'react-router';
import { api } from '../lib/api';
import { AXIS, eurAxis, GRID } from '../lib/chart';
import { Button, Card, Chip, DateField, EmptyState, Select } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { SankeyTooltip } from '../components/SankeyTooltip';
import { chartNumber, formatEur, formatNumber, signClass } from '../lib/format';
import { Money, MoneyText, usePrivacyFormat } from '../lib/privacy';
import { PALETTE } from '../lib/assetClasses';
import { dateLocale } from '../lib/prefs';
import { useUiLocale } from '../lib/useUiLocale';
import { ChartFrame } from '../components/ChartFrame';
import { ChartTooltip } from '../components/ChartTooltip';

type Window = '1m' | '3m' | '6m' | '1y' | 'custom';
// '6m' is budget-only, so it is not in the shared TimeWindow label map.
const WINDOW_LABEL: Record<Exclude<Window, 'custom'>, string> = {
  '1m': '1M',
  '3m': '3M',
  '6m': '6M',
  '1y': '1A',
};

// How many months of history the trend block draws for each period chip.
//
// It follows the selector, but only down to a floor: one month of history is a single
// point and three months are three, and neither reads as a direction, so asking the
// selector for less than the floor still draws the floor. That is why the block can
// look like it ignored the chip, and why it now names the span it is showing
// underneath its title rather than leaving the reader to guess.
//
// A custom period is not on this scale at all. It can be a fortnight or a decade, and
// it says nothing about how many months of history to trend over, so it keeps the
// two-year span the block has always had, and says that too.
const TREND_FLOOR_MONTHS = 6;
const TREND_CUSTOM_MONTHS = 24;
const TREND_WINDOW_MONTHS: Record<Exclude<Window, 'custom'>, number> = {
  '1m': 1,
  '3m': 3,
  '6m': 6,
  '1y': 12,
};

/** The trend span for a window, and whether the floor or the custom rule set it. */
function trendSpan(w: Window): { months: number; reason: 'follows' | 'floor' | 'custom' } {
  if (w === 'custom') return { months: TREND_CUSTOM_MONTHS, reason: 'custom' };
  const asked = TREND_WINDOW_MONTHS[w];
  return asked < TREND_FLOOR_MONTHS
    ? { months: TREND_FLOOR_MONTHS, reason: 'floor' }
    : { months: asked, reason: 'follows' };
}

type NodeKind = 'income' | 'budget' | 'expense' | 'available';

/**
 * The second reading of one side of the flow: the same money per month, and the gap
 * between that and the last month of the period. Both are decimal strings the API
 * divided and subtracted; nothing here does arithmetic on an amount.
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
  expensesByCategory: { category: string; amount: string }[];
  incomeBySource: { label: string; amount: string }[];
  /** Read over the twelve months ending with the period, never over the window it spans. */
  recurring: { label: string; amount: string; months: number; kind: 'expense' }[];
  sankey: {
    nodes: { name: string; kind: NodeKind }[];
    links: { source: number; target: number; value: number }[];
  };
}

/**
 * The three nodes this flow names, in the same colours the budget simulator gives the
 * same three things, and in none that the expense rotation below can reach.
 *
 * `available` was `--c-equities`, which is `PALETTE[0]`: the leftover therefore wore the
 * first expense category's colour in every palette, and "Disponible" and "Logement" came
 * out the same green on the seeded demonstration. `budget` was `--brand`, which equals
 * `--c-equities` in three palettes and `--c-cash` in four, so the trunk joined one end
 * or the other. `--brand` is the accent this product speaks in, not a series; the trunk
 * is a sum, so it takes the neutral residual grey, and the leftover takes the
 * savings-book hue.
 */
const KIND_COLOR: Record<Exclude<NodeKind, 'expense'>, string> = {
  income: 'var(--c-cash)',
  budget: 'var(--c-other)',
  available: 'var(--c-livret)',
};

/**
 * The rotation the expense nodes turn through: the shared palette, less the three
 * colours the named nodes hold.
 *
 * Seven rather than ten, so a reader with more than seven spending categories sees the
 * eighth repeat the first. That is what a rotation does, and each of those nodes carries
 * its category's name beside it; a structural node sharing a category's colour carries
 * nothing to tell them apart, which is what this trades away.
 */
const EXPENSE_PALETTE = PALETTE.filter((c) => !Object.values(KIND_COLOR).includes(c));

/** Colour a node by its kind, rotating through the palette for expenses. */
function colourNodes(nodes: { name: string; kind: NodeKind }[]) {
  let expenseIdx = 0;
  return nodes.map((n) => ({
    ...n,
    color:
      n.kind === 'expense'
        ? EXPENSE_PALETTE[expenseIdx++ % EXPENSE_PALETTE.length]!
        : KIND_COLOR[n.kind],
  }));
}

export function Budget() {
  const { t } = useTranslation('pages');
  const [window, setWindow] = useState<Window>('1m');
  const [accountId, setAccountId] = useState('all');
  const [monthAligned, setMonthAligned] = useState(false);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');

  const custom = window === 'custom';
  // For a custom window, hold the query until both bounds are provided.
  const customReady = !custom || (Boolean(start) && Boolean(end));

  // The synthetic buckets this page draws ("Non catégorisé", the Sankey's Budget and
  // Disponible nodes) are named by the API in the language of the request, which
  // `budget.controller.ts` reads off the header. The key carries the language so a
  // switch refetches them; the URL cannot, since BudgetQueryDto would reject `lang`.
  const lang = useUiLocale();
  const { data, isError, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['budget', window, accountId, monthAligned, start, end, lang],
    queryFn: () => {
      const params = new URLSearchParams({ window });
      if (accountId !== 'all') params.set('accountId', accountId);
      if (monthAligned) params.set('monthAligned', 'true');
      if (custom) {
        if (start) params.set('start', start);
        if (end) params.set('end', end);
      }
      return api.get<BudgetData>(`/budget?${params.toString()}`);
    },
    enabled: customReady,
    placeholderData: keepPreviousData,
  });

  const span = trendSpan(window);
  const { data: series } = useQuery({
    // The span is in the key: without it the cached two-year answer was reused for
    // every chip, which is how the block came to be unable to follow the selector.
    // The account is in it for the same reason, and because the block draws the same
    // months the cards above it total: both narrow to the selected account or neither
    // does, or the two blocks contradict each other on one screen.
    queryKey: ['budget', 'series', span.months, accountId],
    queryFn: () => {
      const params = new URLSearchParams({ months: String(span.months) });
      if (accountId !== 'all') params.set('accountId', accountId);
      return api.get<{ month: string; income: number; expenses: number; savingsRate: number }[]>(
        `/budget/series?${params.toString()}`,
      );
    },
    placeholderData: keepPreviousData,
  });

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
          <div className="flex gap-1 rounded-[var(--radius-sm)] border border-line bg-surface p-0.5">
            {(['1m', '3m', '6m', '1y', 'custom'] as Window[]).map((w) => (
              <Chip key={w} active={w === window} onClick={() => setWindow(w)}>
                {w === 'custom' ? t('budget.window.custom') : WINDOW_LABEL[w]}
              </Chip>
            ))}
          </div>
          <Select value={accountId} onChange={setAccountId} options={accountOptions} />
          <Chip active={monthAligned} onClick={() => setMonthAligned((v) => !v)}>
            {t('budget.monthAligned')}
          </Chip>
          {custom && (
            <div className="flex items-end gap-2">
              <DateField
                id="budget-start"
                label={t('budget.start')}
                value={start}
                onChange={setStart}
              />
              <span className="pb-2.5 text-ink-faint">→</span>
              <DateField id="budget-end" label={t('budget.end')} value={end} onChange={setEnd} />
            </div>
          )}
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
                value={`${savingsRate} %`}
                className={signClass(savingsRate)}
              />
            </div>
            {/* The two rules behind the per-month figures above, written out rather
                than left to be guessed: what they were divided by, and what an
                unfinished month counts for. Both change the answer enough that a
                reader who disagrees with them needs to be able to see them. */}
            {data.averaging && (
              <p className="mt-4 text-xs leading-relaxed text-ink-faint">
                {t('budget.average.rule', {
                  months: formatNumber(Number(data.averaging.months), { decimals: 1 }),
                })}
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
                rate: `${savingsRate} %`,
              }}
              components={[
                <b className="tnum text-ink" />,
                <b className="tnum text-ink" />,
                <b className={`tnum ${signClass(available)}`} />,
                <b className="text-ink" />,
              ]}
            />
          </p>

          {/* Sankey: too dense for phones (node labels collide), so desktop only.
              The distribution bars below carry the same breakdown on mobile. */}
          <div className="hidden md:block">
            <SankeyCard sankey={data.sankey} />
          </div>

          <div className="grid grid-cols-2 gap-6 max-lg:grid-cols-1">
            <DistributionCard items={data.expensesByCategory} total={expenses} />
            <RecurringCard items={data.recurring} />
          </div>

          {series && series.length > 0 && <TrendsCard series={series} span={span} />}
        </>
      )}
    </div>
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
  const tick = (m: string) => {
    const [y, mo] = m.split('-').map(Number);
    return y && mo
      ? new Intl.DateTimeFormat(dateLocale(), { month: 'short', year: '2-digit' }).format(
          new Date(y, mo - 1, 1),
        )
      : m;
  };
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
          <ChartFrame className="h-56" name={t('budget.trends.flows')}>
            <LineChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <CartesianGrid {...GRID} />
              <XAxis dataKey="month" {...AXIS} minTickGap={28} tickFormatter={tick} />
              <YAxis {...eurAxis(pf, 44)} />
              <Tooltip
                content={<ChartTooltip />}
                labelFormatter={(l) => tick(String(l))}
                formatter={(v, n) => [
                  pf.amount(formatEur(chartNumber(v))),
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
          <ChartFrame className="h-56" name={t('budget.trends.savingsRate')}>
            <AreaChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id="bd-sr" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="var(--brand)" stopOpacity={0.03} />
                </linearGradient>
              </defs>
              <CartesianGrid {...GRID} />
              <XAxis dataKey="month" {...AXIS} minTickGap={28} tickFormatter={tick} />
              <YAxis width={40} {...AXIS} tickFormatter={(v: number) => `${v} %`} />
              <Tooltip
                content={<ChartTooltip />}
                labelFormatter={(l) => tick(String(l))}
                formatter={(v) => [`${chartNumber(v)} %`, t('budget.trends.savingsRate')]}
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
          <span aria-hidden="true">{below ? '▼ ' : '▲ '}</span>
          <MoneyText>
            {t(below ? 'budget.average.below' : 'budget.average.above', {
              amount: formatEur(gap),
            })}
          </MoneyText>
        </p>
      )}
    </>
  );
}

function SankeyCard({ sankey }: { sankey: BudgetData['sankey'] }) {
  const { t } = useTranslation('pages');
  const data = useMemo(() => ({ nodes: colourNodes(sankey.nodes), links: sankey.links }), [sankey]);
  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('budget.cashflow')}</h2>
      <div className="h-96 bg-surface">
        {sankey.links.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <Sankey
              aria-label={t('budget.cashflow')}
              data={data}
              nodePadding={24}
              nodeWidth={12}
              sort={false}
              linkCurvature={0.5}
              margin={{ top: 10, right: 150, bottom: 10, left: 120 }}
              node={<SankeyNode />}
              link={<SankeyLink />}
            >
              <Tooltip content={<SankeyTooltip money />} />
            </Sankey>
          </ResponsiveContainer>
        ) : (
          <p className="grid h-full place-items-center text-sm text-ink-faint">
            {t('budget.notEnoughData')}
          </p>
        )}
      </div>
    </Card>
  );
}

function DistributionCard({
  items,
  total,
}: {
  items: BudgetData['expensesByCategory'];
  total: number;
}) {
  const { t } = useTranslation('pages');
  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">
        {t('budget.expensesDistribution')}
      </h2>
      {items.length === 0 ? (
        <p className="py-4 text-sm text-ink-faint">{t('budget.noExpenses')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((it) => {
            const amount = Number(it.amount);
            const share = total > 0 ? amount / total : 0;
            // Magnitude, not identity: one hue, ranked by bar length. The category
            // name in the label carries the identity, so no per-category colour.
            return (
              <li key={it.category}>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-ink">{it.category}</span>
                  <span className="tnum text-ink-soft">
                    <Money>{formatEur(amount)}</Money>
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.max(share * 100, 1)}%`, background: 'var(--brand)' }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function RecurringCard({ items }: { items: BudgetData['recurring'] }) {
  const { t } = useTranslation('pages');
  return (
    <Card className="animate-rise">
      <h2 className="font-display text-lg tracking-tight">{t('budget.recurring.title')}</h2>
      {/* The one thing the reader cannot guess: this card does not follow the window
          chips above it, because a month of history cannot show a monthly cadence. */}
      <p className="mb-4 mt-1 text-xs text-ink-faint">{t('budget.recurring.span')}</p>
      {items.length === 0 ? (
        <p className="py-4 text-sm text-ink-faint">{t('budget.recurring.empty')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {items.map((it) => (
            <li key={it.label} className="flex items-center justify-between py-2.5 text-sm">
              <span className="text-ink">{it.label}</span>
              <span className="tnum text-ink-soft">
                <MoneyText>
                  {t('budget.recurring.item', {
                    amount: formatEur(it.amount),
                    n: it.months,
                  })}
                </MoneyText>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ---- sankey renderers ---- */

interface NodeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: { name: string; value: number; color?: string };
  containerWidth?: number;
}
function SankeyNode({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  payload,
  containerWidth = 0,
}: NodeProps) {
  const color = payload?.color ?? 'var(--c-other)';
  const leftHalf = x < containerWidth / 2;
  const tx = leftHalf ? x + width + 6 : x - 6;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={2} fill={color} />
      <text
        x={tx}
        y={y + height / 2}
        textAnchor={leftHalf ? 'start' : 'end'}
        dominantBaseline="middle"
        fontSize={11}
        fill="var(--ink)"
      >
        <tspan fontWeight={500}>{payload?.name}</tspan>
        <tspan fill="var(--ink-faint)">
          {' '}
          <Money>{formatEur(payload?.value ?? 0, { compact: true })}</Money>
        </tspan>
      </text>
    </g>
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
