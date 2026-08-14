import { Fragment, useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Area,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Link } from 'react-router';
import { api } from '../lib/api';
import { TOOLTIP_STYLE } from '../lib/chart';
import { Button, Card, EmptyState, StatTile } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { chartNumber, formatEur, formatNumber } from '../lib/format';
import { usePrivacyFormat } from '../lib/privacy';
import { dateLocale } from '../lib/prefs';
import { useNarrowerThan } from '../lib/useNarrowerThan';

// Small inline checkmark (no dedicated icon in the exported lucide set).
function CheckMark() {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M20 6 9 17l-5-5"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface Milestone {
  threshold: number;
  reached: string | null; // YYYY-MM
  projected: string | null; // YYYY-MM
}
interface AnalyticsResponse {
  rate: number;
  milestones: Milestone[];
  series: { date: string; total: number }[];
}

// "50 k€", "1 M€", "1,5 M€".
function formatThreshold(v: number): string {
  if (v >= 1_000_000) {
    const m = v / 1_000_000;
    return `${formatNumber(m, { maxDecimals: 1 })} M€`;
  }
  return `${Math.round(v / 1000)} k€`;
}

// "2021-04" -> "avr. 2021" (or "Apr 2021" in English).
function formatMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Intl.DateTimeFormat(dateLocale(), { month: 'short', year: 'numeric' }).format(
    new Date(y, m - 1, 1),
  );
}

export function Projections() {
  const { t } = useTranslation('analytics');
  const pf = usePrivacyFormat();
  const [rate, setRate] = useState(5);
  const [seeded, setSeeded] = useState(false);

  const { data, isError, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['analytics', 'projections', rate],
    queryFn: () => api.get<AnalyticsResponse>(`/analytics?rate=${rate}`),
    placeholderData: keepPreviousData,
  });
  const { data: budget } = useQuery({
    queryKey: ['budget', '1y', 'all', 'projections'],
    queryFn: () =>
      api.get<{ income: string; expenses: string; available: string }>('/budget?window=1y'),
  });

  // Picks up the default rate returned by the API on first load.
  useEffect(() => {
    if (data && !seeded) {
      setRate(data.rate);
      setSeeded(true);
    }
  }, [data, seeded]);

  const milestones = data?.milestones ?? [];
  const nextIdx = milestones.findIndex((m) => !m.reached);

  /**
   * The least the horizontal strip below needs, in pixels, for the milestones it holds.
   *
   * Its floor is arithmetic and not a guess: a dot is `w-4`, the rule between two of them
   * is `w-24` at its narrowest, and the row carries `px-10`. Eleven milestones therefore
   * ask for 1 216 px at minimum, which most windows of this app never give a card: on the
   * demonstration account the strip hid 900 px at 390px and was still hiding some at 1440.
   * The strip is kept where it fits and stands up where it does not, so a reader with
   * three milestones sees the same row they always saw.
   *
   * This is a floor and not the drawn width: the rules `grow`, so past this the strip
   * spreads into whatever the card gives it rather than stopping short of the right edge.
   *
   * Measured on the box the strip lives in and not on the card around it: that card
   * carries `p-5`, so its content has 40px less than it does.
   */
  const stripWidth = milestones.length * 112 - 16;
  const { ref: milestonesRef, narrow } = useNarrowerThan(stripWidth);

  // Forward projection of net worth: compound the latest value at the chosen
  // annual rate (mid), plus a prudent (rate-2) and optimistic (rate+2) band.
  // The mid line matches the table's projected dates (same growth model).
  const latestNet = data?.series?.length ? data.series[data.series.length - 1]!.total : 0;
  const projection = useMemo(() => {
    if (latestNet <= 0) return [];
    const startYear = new Date().getFullYear();
    const g = 1 + rate / 100;
    const gLow = 1 + Math.max(rate - 2, 0) / 100;
    const gHigh = 1 + (rate + 2) / 100;
    const target = milestones[milestones.length - 1]?.threshold ?? latestNet * 4;
    let horizon = 30;
    if (rate > 0 && target > latestNet) {
      horizon = Math.min(40, Math.ceil(Math.log(target / latestNet) / Math.log(g)) + 2);
    }
    return Array.from({ length: horizon + 1 }, (_, y) => ({
      year: startYear + y,
      value: Math.round(latestNet * g ** y),
      low: Math.round(latestNet * gLow ** y),
      high: Math.round(latestNet * gHigh ** y),
    }));
  }, [latestNet, rate, milestones]);
  const endVal = projection.length ? projection[projection.length - 1]!.value : 0;
  const refLines = milestones.filter((m) => m.threshold > latestNet && m.threshold <= endVal);

  // Financial independence (4% safe withdrawal rule). Years to FI compound the
  // net worth at the chosen rate plus the last 12 months of savings.
  const SWR = 0.04;
  const annualExpenses = budget ? Number(budget.expenses) : 0;
  const annualSavings = budget ? Number(budget.available) : 0;
  const passiveIncome = latestNet * SWR;
  const fireNumber = annualExpenses > 0 ? annualExpenses / SWR : 0;
  const progress = fireNumber > 0 ? Math.min(latestNet / fireNumber, 1) : 0;
  let yearsToFire: number | null = null;
  if (fireNumber > 0 && latestNet < fireNumber) {
    let nw = latestNet;
    const g = 1 + rate / 100;
    for (let y = 1; y <= 60; y++) {
      nw = nw * g + annualSavings;
      if (nw >= fireNumber) {
        yearsToFire = y;
        break;
      }
    }
  } else if (fireNumber > 0) {
    yearsToFire = 0;
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('projections.title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('projections.subtitle')}</p>
      </div>

      {/* Nothing to project from. Every figure of this page compounds the latest net
          worth, and compounding zero is zero at any rate and any horizon: the card
          below drew eleven milestones whose date was a dash, one per line, which is a
          list that answers nothing and cannot be acted on from here. Said once, with
          the way out, instead.

          `data &&` is not decoration: with the request failed there is no net worth to
          read either, `latestNet` falls back to the same zero, and this card told a
          reader with a six-figure portfolio that they had nothing to project. The
          milestones block below says what actually happened, and offers to ask
          again. */}
      {!isLoading && data && latestNet <= 0 && (
        <EmptyState
          title={t('projections.nothing.title')}
          help={t('projections.nothing.help')}
          action={
            <Link to="/ajouter">
              <Button>{t('projections.nothing.cta')}</Button>
            </Link>
          }
          footnote={t('projections.nothing.footnote')}
        />
      )}

      {fireNumber > 0 && (
        <Card className="animate-rise">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="font-display text-lg tracking-tight">{t('projections.fire.title')}</h2>
            <span className="text-xs uppercase tracking-wider text-ink-faint">
              {t('projections.fire.subtitle')}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
            <StatTile
              label={t('projections.fire.passive')}
              value={`${formatEur(passiveIncome)}`}
              sub={`${pf.amount(formatEur(passiveIncome / 12))}/${t('projections.fire.perMonth')}`}
              info={t('projections.fire.passiveInfo')}
              money
            />
            <StatTile
              label={t('projections.fire.number')}
              value={formatEur(fireNumber)}
              info={t('projections.fire.numberInfo')}
              money
            />
            <StatTile
              label={t('projections.fire.progress')}
              value={`${Math.round(progress * 100)} %`}
              valueClass="text-brand"
            />
            <StatTile
              label={t('projections.fire.years')}
              value={
                yearsToFire === 0
                  ? t('projections.fire.reached')
                  : yearsToFire != null
                    ? `${yearsToFire} ${t('projections.fire.yearsUnit')}`
                    : '—'
              }
            />
          </div>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-brand"
              style={{ width: `${Math.max(progress * 100, 1)}%` }}
            />
          </div>
          <p className="mt-3 text-xs text-ink-faint">{t('projections.fire.note')}</p>
        </Card>
      )}

      {projection.length > 1 && (
        <Card className="animate-rise">
          <h2 className="mb-4 font-display text-lg tracking-tight">
            {t('projections.curveTitle')}
          </h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={projection} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                <defs>
                  <linearGradient id="pj" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="var(--brand)" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="year"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  minTickGap={32}
                />
                <YAxis
                  width={52}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(v: number) => pf.axis(formatEur(v, { compact: true }))}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(v, name) => [pf.amount(formatEur(chartNumber(v))), name]}
                  labelFormatter={(l) => String(chartNumber(l))}
                />
                {refLines.map((m) => (
                  <ReferenceLine
                    key={m.threshold}
                    y={m.threshold}
                    stroke="var(--line-strong)"
                    strokeDasharray="3 3"
                    label={{
                      value: formatThreshold(m.threshold),
                      position: 'insideTopRight',
                      fill: 'var(--ink-faint)',
                      fontSize: 10,
                    }}
                  />
                ))}
                <Area
                  type="monotone"
                  dataKey="value"
                  name={t('projections.scenarioMid')}
                  stroke="var(--brand)"
                  strokeWidth={2}
                  fill="url(#pj)"
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="high"
                  name={t('projections.scenarioHigh')}
                  stroke="var(--ink-faint)"
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="low"
                  name={t('projections.scenarioLow')}
                  stroke="var(--ink-faint)"
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                  dot={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-soft">
            <li className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: 'var(--brand)' }}
              />
              <span>
                {t('projections.scenarioMid')} ({formatNumber(rate, { maxDecimals: 2 })} %)
              </span>
            </li>
            <li className="flex items-center gap-2">
              <span className="h-0.5 w-4 shrink-0" style={{ background: 'var(--ink-faint)' }} />
              <span>{t('projections.scenarioBand')}</span>
            </li>
          </ul>
          <p className="mt-3 text-xs text-ink-faint">{t('projections.curveNote')}</p>
        </Card>
      )}

      {(isLoading || latestNet > 0) && (
        <Card className="animate-rise overflow-hidden">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg tracking-tight">{t('projections.milestones')}</h2>
            <label className="flex items-center gap-2 text-sm text-ink-soft">
              {t('projections.growth')}
              <input
                type="number"
                value={rate}
                min={-100}
                max={1000}
                step={0.5}
                onChange={(e) => setRate(Number(e.target.value))}
                className="no-spinner w-20 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-2.5 py-1.5 text-right text-sm tnum text-ink focus:border-brand focus:outline-none"
              />
              <span>{t('projections.perYear')}</span>
            </label>
          </div>

          <div ref={milestonesRef}>
            {isError && !data ? (
              /* "Pas encore de projection. Les jalons apparaissent une fois l'historique
                constitué." is a sentence about a young account, and it was what a reader
                with ten years of history met when the request failed. */
              <LoadError inline onRetry={() => void refetch()} retrying={isFetching} />
            ) : isLoading && !data ? (
              <p className="py-8 text-sm text-ink-faint">{t('projections.loading')}</p>
            ) : milestones.length === 0 ? (
              <p className="py-8 text-ink-soft">{t('projections.empty')}</p>
            ) : narrow ? (
              /* The same milestones, standing up, when the row of them does not fit. Lying
             down it hid 900 px of itself at 390 px: sixteen of its twenty-two texts were
             drawn outside the card, thresholds and dates alike, and nothing on screen
             said a sideways swipe was needed. The dot, its rule to the one above and the
             three states they carry all survive the turn, so the shape a reader learned
             on a desktop is the shape they meet on a phone. */
              <ol className="py-2" aria-label={t('projections.milestones')}>
                {milestones.map((m, i) => {
                  const isNext = i === nextIdx;
                  const reached = Boolean(m.reached);
                  return (
                    <li key={m.threshold} className="flex gap-3">
                      {/* The rail: the rule joining this milestone to the one above, then the
                      dot itself, in one column so the dots line up whatever the row holds. */}
                      <div className="flex w-4 shrink-0 flex-col items-center">
                        <div
                          className={`w-0.5 flex-1 ${i === 0 ? '' : reached ? 'bg-positive/50' : 'bg-line'}`}
                        />
                        <span
                          className={`shrink-0 rounded-full border-2 ${isNext ? 'h-5 w-5' : 'h-3.5 w-3.5'} ${
                            reached
                              ? 'bg-positive border-surface'
                              : isNext
                                ? 'bg-surface border-brand'
                                : 'bg-line border-surface'
                          }`}
                        />
                        <div
                          className={`w-0.5 flex-1 ${i === milestones.length - 1 ? '' : reached ? 'bg-positive/50' : 'bg-line'}`}
                        />
                      </div>
                      <div className="flex flex-1 flex-wrap items-baseline justify-between gap-x-3 py-2.5">
                        <span
                          className={`whitespace-nowrap font-display tracking-tight tnum ${isNext ? 'text-base text-brand' : reached ? 'text-ink' : 'text-ink-soft'}`}
                        >
                          {formatThreshold(m.threshold)}
                        </span>
                        <span className="whitespace-nowrap text-xs">
                          {reached ? (
                            <span className="inline-flex items-center gap-1 tnum text-positive">
                              <CheckMark />
                              {formatMonth(m.reached!)}
                            </span>
                          ) : m.projected ? (
                            <span
                              className={`tnum ${isNext ? 'font-medium text-brand' : 'text-ink-faint'}`}
                            >
                              {formatMonth(m.projected)}
                            </span>
                          ) : (
                            <span className="text-ink-faint">—</span>
                          )}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <div
                className="overflow-x-auto"
                // The milestone strip scrolls sideways and holds nothing focusable, so
                // without this a keyboard has no way to reach the milestones past the
                // fold. Every other scrolling area of the app contains links or inputs,
                // which is why this is the only one that needs it.
                tabIndex={0}
              >
                <div className="flex min-w-max items-center px-10 py-9">
                  {/* The rules `grow` and the dots do not, so the extra room a wide card has
                  over `stripWidth` is shared out between the milestones instead of piling
                  up past the last one. Without it the row was laid out at its 1 216 px
                  floor and left flush: at a 1 600 px window the card gave its content
                  1 262 px, the last dot sat 94 px short of the inner edge and the first
                  sat 48 px from its own, which is the lopsided rail this fixes. Sharing
                  the slack only ever pushes the labels apart, so nothing that reads today
                  starts colliding on a wider screen. The 48 px that stay either side are
                  the dot's radius plus the `px-10` gutter the outermost labels hang into:
                  measured on the demonstration account, the widest of them overhangs its
                  dot by 37 px, so the gutter is what keeps them inside the card. */}
                  {milestones.map((m, i) => {
                    const isNext = i === nextIdx;
                    const reached = Boolean(m.reached);
                    const dot = reached
                      ? 'bg-positive border-surface'
                      : isNext
                        ? 'bg-surface border-brand'
                        : 'bg-line border-surface';
                    return (
                      <Fragment key={m.threshold}>
                        {i > 0 && (
                          <div
                            className={`h-0.5 w-24 shrink-0 grow ${reached ? 'bg-positive/50' : 'bg-line'}`}
                          />
                        )}
                        <div className="relative flex h-4 w-4 shrink-0 items-center justify-center">
                          <span
                            className={`${isNext ? 'h-5 w-5' : 'h-3.5 w-3.5'} rounded-full border-2 ${dot}`}
                          />
                          <span
                            className={`absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap font-display tracking-tight tnum ${isNext ? 'text-base text-brand' : reached ? 'text-ink' : 'text-ink-soft'}`}
                          >
                            {formatThreshold(m.threshold)}
                          </span>
                          <span className="absolute -bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs">
                            {reached ? (
                              <span className="inline-flex items-center gap-1 tnum text-positive">
                                <CheckMark />
                                {formatMonth(m.reached!)}
                              </span>
                            ) : m.projected ? (
                              <span
                                className={`tnum ${isNext ? 'font-medium text-brand' : 'text-ink-faint'}`}
                              >
                                {formatMonth(m.projected)}
                              </span>
                            ) : (
                              <span className="text-ink-faint">—</span>
                            )}
                          </span>
                        </div>
                      </Fragment>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <p className="mt-3 text-xs text-ink-faint">{t('projections.note')}</p>
        </Card>
      )}
    </div>
  );
}
