import { memo, useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import {
  Area,
  AreaChart,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../../lib/api';
import { LoadError } from '../LoadError';
import { TOOLTIP_STYLE } from '../../lib/chart';
import { chartNumber, formatEur, formatNumber, formatPercent } from '../../lib/format';
import { Money, MoneyText, usePrivacyFormat } from '../../lib/privacy';
import {
  DEFAULT_VOLATILITY_PCT,
  MAX_YEARS,
  SCENARIOS,
  calibrate,
  drawShocks,
  orderingPair,
  simulate,
  type BandPoint,
  type CalibrationRow,
  type OrderingPoint,
} from '../../lib/monteCarlo';
import { Button, Card, Loading } from '../ui';
import { RecordCard, RecordFact, RecordList } from '../recordList';
import { useNarrowerThan } from '../../lib/useNarrowerThan';
import { IconArrowRight } from '../icons';
import {
  MONTE_CARLO_SOURCES,
  crossRefHref,
  crossRefLabel,
  type CrossRef,
} from '../learn/crossRefs';

/**
 * "And what if the markets do not average out?"
 *
 * The eighth simulator, and it sits with the others rather than in the Learn area for
 * the reason every one of them does: it answers "what happens to my money if", from
 * the reader's own net worth and from a rate and a horizon they set. A lesson does not
 * change when your figures change; this does.
 *
 * What it teaches is still the course's business, and the course is where it is offered
 * from: the section on spending the capital, the one on horizon and sequence, and the
 * two glossary terms all carry a link to it (see `learn/crossRefs.ts`), and it links
 * back to them at the foot.
 *
 * The 4 % rule rests on an average return. Here the reader finds out that the average
 * almost never happens and that the *order* of the good and the bad years decides the
 * outcome as much as their mean does.
 *
 * Every number on it is drawn by `lib/monteCarlo`, from assumptions the course already
 * states and the page repeats on screen. It is deliberately not a forecast: the success
 * rate is presented as a comparison between withdrawal rates and says so twice, once
 * under the figure and once in the section that lists what the model gets wrong.
 *
 * Laid out to stay short. The two charts share a row rather than stacking, the two
 * text-heavy blocks at the foot share another, and the fan and the ruin curve carry the
 * same year axis so a year read on one is found on the other.
 *
 * Three things keep a slider drag smooth, and the third is the one that mattered.
 * The markets are drawn once per horizon and volatility and only replayed after that.
 * The results are deferred, so the thumb follows the finger and the charts catch up.
 * And every chart is memoised on its own data: without that, the urgent render that
 * moves the thumb rebuilt three recharts trees per frame and the page ran at 7 fps
 * however cheap the arithmetic behind it was.
 */

/** The rates the calibration table walks, around the 4 % the course teaches. */
const RATES = [3, 3.5, 4, 4.5, 5, 5.5];

interface Wealth {
  netWorth: { net: string };
}

interface Limit {
  title: string;
  body: string;
}

const toneOf = (rate: number) =>
  rate >= 0.9 ? 'text-positive' : rate >= 0.75 ? 'text-gold' : 'text-negative';

/**
 * Read off the whole percentage the reader is shown, not the fraction behind it: at a
 * success rate of 0.849 the figure rounds to 85 % and a threshold on the fraction put
 * the sentence for a worse band next to it.
 */
const verdictOf = (rate: number) => {
  const shown = Math.round(rate * 100);
  return shown >= 95 ? 'high' : shown >= 85 ? 'good' : shown >= 70 ? 'weak' : 'poor';
};

/**
 * Every amount on this page is a drawn future, so it is rounded to the euro. Cents on a
 * thirty-year scenario are noise dressed as precision.
 */
const EURO = { decimals: 0 } as const;

const AXIS = { fill: 'var(--ink-faint)', fontSize: 11 } as const;
const MARGIN = { top: 4, right: 4, bottom: 0, left: 0 } as const;

/**
 * The year axis, shared by the three charts so that a year read on one is found on the
 * others. Five marks including both ends: left to recharts they landed on 1, 5, 9, 13
 * and the fan and the ruin curve read as two unrelated axes.
 */
function useYearAxis(years: number) {
  const { t } = useTranslation('tools');
  return {
    ticks: [...new Set([0, 1, 2, 3, 4].map((n) => Math.round((years / 4) * n)))],
    format: (value: number) => (value === 0 ? '0' : `${value} ${t('common.unitYears')}`),
    label: (value: unknown) => t('monteCarlo.yearLabel', { years: chartNumber(value).toString() }),
  };
}

export function MonteCarlo() {
  const { t } = useTranslation('tools');

  // The shortest window there is: the headline net worth does not depend on it, and
  // this page has no use for the series the window sizes.
  const { data, isError, isFetching, refetch, isLoading } = useQuery({
    queryKey: ['dashboard', '7d', 'all'],
    queryFn: () => api.get<Wealth>('/dashboard?window=7d&category=all'),
  });

  const [ratePct, setRatePct] = useState(4);
  const [years, setYears] = useState(30);
  const [volatilityPct, setVolatilityPct] = useState(DEFAULT_VOLATILITY_PCT);
  const [capital, setCapital] = useState<number | null>(null);

  // Number() on an amount is a defect where a cent can be lost; here the amount is the
  // starting point of a drawing, rounded to the euro on the way in, and the reader can
  // type over it. Nothing downstream writes it back.
  const netWorth = data ? Math.max(0, Math.round(Number(data.netWorth.net))) : null;
  useEffect(() => {
    if (netWorth !== null && capital === null) setCapital(netWorth);
  }, [netWorth, capital]);

  // Deferred one primitive at a time, never as an object: a fresh object each render
  // would never settle.
  const slowRate = useDeferredValue(ratePct);
  const slowYears = useDeferredValue(years);
  const slowVolatility = useDeferredValue(volatilityPct);
  const slowCapital = useDeferredValue(capital ?? 0);

  // Drawn once for the whole page and then only replayed: no control below can deal a
  // new set of markets, which is what makes every one of them cheap to drag.
  const shocks = useMemo(() => drawShocks(), []);
  // The conditions are memoised apart from the rate, so dragging the withdrawal
  // slider replays the fan and the ordering pair but not the table's six rows.
  const conditions = useMemo(
    () => ({ capital: slowCapital, years: slowYears, volatilityPct: slowVolatility }),
    [slowCapital, slowYears, slowVolatility],
  );
  const inputs = useMemo(() => ({ ...conditions, ratePct: slowRate }), [conditions, slowRate]);
  const run = useMemo(() => simulate(shocks, inputs), [shocks, inputs]);
  const rows = useMemo(() => calibrate(shocks, conditions, RATES), [shocks, conditions]);
  const pair = useMemo(() => orderingPair(shocks, inputs), [shocks, inputs]);

  const scenarios = formatNumber(SCENARIOS);
  const euro = (value: number) => formatEur(value, EURO);

  // Before `EmptyWealth`, which says the reader owns nothing: a simulator that
  // announces an empty portfolio because a request failed is a wrong answer, not a
  // missing one.
  if (isError && !data)
    return <LoadError inline onRetry={() => void refetch()} retrying={isFetching} />;

  if (isLoading || capital === null) {
    if (netWorth === null && !isLoading) return <EmptyWealth />;
    return <Loading label={t('monteCarlo.loading')} />;
  }

  if (netWorth === 0 && capital === 0) return <EmptyWealth />;

  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-[80ch] text-sm text-ink-soft">{t('monteCarlo.intro', { scenarios })}</p>

      <Card className="animate-rise flex flex-col gap-5">
        {/* The two charts share a row and the same year axis. */}
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col">
            <ChartHead title={t('monteCarlo.fan.title')} hint={t('monteCarlo.fan.hint')} />
            <FanChart band={run.band} />
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
              <Key swatch="bg-brand/15">{t('monteCarlo.fan.outer')}</Key>
              <Key swatch="bg-brand/30">{t('monteCarlo.fan.inner')}</Key>
              <Key swatch="bg-brand" line>
                {t('monteCarlo.fan.median')}
              </Key>
            </ul>
            <p className="mt-1.5 text-xs text-ink-faint">{t('monteCarlo.fan.edges')}</p>
          </div>

          <div className="flex min-w-0 flex-col">
            <ChartHead title={t('monteCarlo.ruin.title')} hint={t('monteCarlo.ruin.hint')} />
            <RuinChart band={run.band} />
            <p className="mt-2 text-xs text-ink-faint">
              {run.firstRuinYear !== null && run.halfOfFailuresBy !== null
                ? t('monteCarlo.ruin.when', {
                    first: run.firstRuinYear,
                    half: run.halfOfFailuresBy,
                  })
                : t('monteCarlo.ruin.never')}
            </p>
          </div>
        </div>

        {/* The figure Monte Carlo actually produces, between the charts it summarises
            and the slider that moves it. */}
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5 border-t border-line pt-4">
          <span
            className={clsx(
              'font-display text-4xl leading-none tracking-tight tnum',
              toneOf(run.successRate),
            )}
          >
            {formatPercent(run.successRate * 100, 0)}
          </span>
          <span className="text-sm font-medium text-ink">{t('monteCarlo.success.label')}</span>
          <span className="text-sm text-ink-soft">
            {t(`monteCarlo.success.verdict.${verdictOf(run.successRate)}`)}
          </span>
        </div>
        <div className="-mt-3 flex flex-col gap-1 text-xs text-ink-faint">
          <p>{t('monteCarlo.success.sub', { scenarios })}</p>
          <p className="text-ink-soft">
            <MoneyText>
              {`${t('monteCarlo.success.median', {
                amount: euro(run.final.median),
                years: slowYears,
              })} ${
                run.final.p10 > 0
                  ? t('monteCarlo.success.lowest', { amount: euro(run.final.p10) })
                  : t('monteCarlo.success.lowestDry', { depleted: run.depletedPer100 })
              }`}
            </MoneyText>
          </p>
          <p>
            {t('monteCarlo.success.notAPromise')} {t('monteCarlo.success.sizeless')}
          </p>
        </div>

        <div className="grid gap-x-6 gap-y-4 border-t border-line pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <Slider
            label={t('monteCarlo.controls.rate')}
            display={formatPercent(ratePct, 1)}
            sub={t('monteCarlo.controls.ratePerYear', {
              amount: euro(capital * (ratePct / 100)),
            })}
            min={2}
            max={7}
            step={0.1}
            value={ratePct}
            onChange={setRatePct}
          />
          <Slider
            label={t('monteCarlo.controls.horizon')}
            display={`${years} ${t('common.unitYears')}`}
            min={10}
            max={MAX_YEARS}
            step={1}
            value={years}
            onChange={setYears}
          />
          <Slider
            label={t('monteCarlo.controls.volatility')}
            display={formatPercent(volatilityPct, 0)}
            min={5}
            max={25}
            step={1}
            value={volatilityPct}
            onChange={setVolatilityPct}
          />
          <CapitalField
            label={t('monteCarlo.controls.capital')}
            hint={t('monteCarlo.controls.capitalFrom')}
            value={capital}
            onChange={setCapital}
          />
        </div>
      </Card>

      {/* The reader has just moved the sliders and seen their own rate, so the question
          in hand is "and what would another rate give?". The table answers it straight
          away; the two orders are the deeper point and land better after it. */}
      <Card className="animate-rise">
        <ChartHead title={t('monteCarlo.table.title')} hint={t('monteCarlo.table.hint')} />
        <CalibrationTable rows={rows} current={slowRate} />
        <p className="mt-3 text-xs text-ink-faint">{t('monteCarlo.table.note')}</p>
      </Card>

      <Card className="animate-rise grid gap-5 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col">
          <ChartHead
            title={t('monteCarlo.ordering.title')}
            hint={t('monteCarlo.ordering.hint', {
              years: slowYears,
              mean: formatPercent(pair.compoundReturn * 100, 1),
            })}
          />
          <OrderingChart points={pair.points} />
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
            <Key swatch="bg-negative" line>
              {t('monteCarlo.ordering.worstFirst')}
            </Key>
            <Key swatch="bg-[var(--c-cash)]" line>
              {t('monteCarlo.ordering.bestFirst')}
            </Key>
          </ul>
        </div>
        <div className="flex min-w-0 flex-col justify-center gap-3">
          <p className="text-sm text-ink">
            <MoneyText>
              {t('monteCarlo.ordering.result', {
                years: slowYears,
                worst: euro(pair.endWorstFirst),
                best: euro(pair.endBestFirst),
              })}
            </MoneyText>
          </p>
          <p className="text-sm text-ink-soft">
            <MoneyText>
              {t('monteCarlo.ordering.proof', { amount: euro(pair.untouched) })}
            </MoneyText>
          </p>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="animate-rise">
          <h3 className="font-display text-base tracking-tight">
            {t('monteCarlo.assumptions.title')}
          </h3>
          <dl className="mt-3 flex flex-col gap-2 text-sm">
            <Assumption term={t('monteCarlo.assumptions.returnTerm')}>
              {t('monteCarlo.assumptions.returnDef')}
            </Assumption>
            <Assumption term={t('monteCarlo.assumptions.volatilityTerm')}>
              {t('monteCarlo.assumptions.volatilityDef', {
                value: formatPercent(slowVolatility, 0),
              })}
            </Assumption>
            <Assumption term={t('monteCarlo.assumptions.withdrawalTerm')}>
              <MoneyText>
                {t('monteCarlo.assumptions.withdrawalDef', { amount: euro(run.withdrawal) })}
              </MoneyText>
            </Assumption>
            <Assumption term={t('monteCarlo.assumptions.inflationTerm')}>
              {t('monteCarlo.assumptions.inflationDef')}
            </Assumption>
            <Assumption term={t('monteCarlo.assumptions.drawTerm')}>
              {t('monteCarlo.assumptions.drawDef', { scenarios })}
            </Assumption>
          </dl>
          <p className="mt-3 border-t border-line pt-3 text-xs text-ink-faint">
            {t('monteCarlo.assumptions.ignored')}
          </p>
        </Card>

        <Card className="animate-rise">
          <h3 className="font-display text-base tracking-tight">{t('monteCarlo.limits.title')}</h3>
          <p className="mt-1 text-xs text-ink-faint">{t('monteCarlo.limits.hint')}</p>
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {(t('monteCarlo.limits.list', { returnObjects: true }) as Limit[]).map((limit) => (
              <li key={limit.title}>
                <span className="font-medium text-ink">{limit.title}</span>{' '}
                <span className="text-ink-soft">{limit.body}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Sources />
    </div>
  );
}

/**
 * The way back to the lesson this simulator puts to the test.
 *
 * Shaped like the Learn area's own `CrossRefs` row and deliberately not using it: that
 * component reads its wording from the `learn` namespace, which is registered lazily by
 * the Learn chunk and carries the whole course text, so rendering it here would either
 * show raw keys or drag several hundred kilobytes of chapters into a simulator. The
 * references themselves are the shared ones, declared where the integrity check lives,
 * exactly as the Objectifs page does it in `goals/LearnLink`.
 */
function Sources() {
  const { t, i18n } = useTranslation('tools');
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="font-mono text-xs tracking-wide text-ink-faint uppercase">
        {t('monteCarlo.sources.label')}
      </span>
      {MONTE_CARLO_SOURCES.map((reference: CrossRef) => {
        const label = crossRefLabel(reference, i18n.language);
        return (
          <Link
            key={label}
            to={crossRefHref(reference, i18n.language)}
            // The title alone does not say what it leads to, so the kind is repeated in
            // the accessible name, the way both other renderers of a reference do it.
            aria-label={t(
              reference.to === 'course'
                ? 'monteCarlo.sources.openSection'
                : 'monteCarlo.sources.openTerm',
              { title: label },
            )}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-line px-2.5 py-1 text-xs font-medium text-ink-soft transition-colors hover:border-line-strong hover:bg-surface-2 hover:text-ink"
          >
            {label}
            <IconArrowRight width={12} height={12} className="text-ink-faint" />
          </Link>
        );
      })}
    </div>
  );
}

/**
 * The bands, drawn as two nested ranges with the median over them.
 *
 * Memoised on the band alone, so moving a slider rebuilds this tree once the results
 * catch up rather than once per frame of the drag.
 */
const FanChart = memo(function FanChart({ band }: { band: BandPoint[] }) {
  const { t } = useTranslation('tools');
  const pf = usePrivacyFormat();
  const axis = useYearAxis(band[band.length - 1]?.year ?? 0);
  const compact = (value: number) => formatEur(value, { compact: true });

  return (
    <div className="h-52">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={band} margin={MARGIN}>
          <XAxis
            dataKey="year"
            tickLine={false}
            axisLine={false}
            tick={AXIS}
            tickFormatter={axis.format}
            ticks={axis.ticks}
          />
          <YAxis
            width={52}
            tickLine={false}
            axisLine={false}
            tick={AXIS}
            tickFormatter={(v: number) => pf.axis(compact(v))}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            labelFormatter={axis.label}
            formatter={(value, name) => [
              Array.isArray(value)
                ? t('monteCarlo.range', {
                    low: pf.amount(compact(chartNumber(value[0]))),
                    high: pf.amount(compact(chartNumber(value[1]))),
                  })
                : pf.amount(formatEur(chartNumber(value), EURO)),
              name,
            ]}
          />
          <Area
            dataKey="outer"
            name={t('monteCarlo.fan.outer')}
            stroke="none"
            fill="var(--brand)"
            fillOpacity={0.14}
            isAnimationActive={false}
          />
          <Area
            dataKey="inner"
            name={t('monteCarlo.fan.inner')}
            stroke="none"
            fill="var(--brand)"
            fillOpacity={0.3}
            isAnimationActive={false}
          />
          <Line
            dataKey="median"
            name={t('monteCarlo.fan.median')}
            stroke="var(--brand)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
});

/** How the risk accumulates: the share of scenarios already exhausted at each year. */
const RuinChart = memo(function RuinChart({ band }: { band: BandPoint[] }) {
  const { t } = useTranslation('tools');
  const axis = useYearAxis(band[band.length - 1]?.year ?? 0);

  return (
    <div className="h-52">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={band} margin={MARGIN}>
          <defs>
            <linearGradient id="mcRuin" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--negative)" stopOpacity={0.32} />
              <stop offset="100%" stopColor="var(--negative)" stopOpacity={0.04} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="year"
            tickLine={false}
            axisLine={false}
            tick={AXIS}
            tickFormatter={axis.format}
            ticks={axis.ticks}
          />
          <YAxis
            width={52}
            tickLine={false}
            axisLine={false}
            tick={AXIS}
            tickFormatter={(v: number) => formatPercent(v * 100, 0)}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            labelFormatter={axis.label}
            formatter={(value, name) => [formatPercent(chartNumber(value) * 100, 1), name]}
          />
          <Area
            dataKey="ruined"
            name={t('monteCarlo.ruin.series')}
            stroke="var(--negative)"
            strokeWidth={2}
            fill="url(#mcRuin)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
});

/** One market, two orders. The whole reason the page exists, in one picture. */
const OrderingChart = memo(function OrderingChart({ points }: { points: OrderingPoint[] }) {
  const { t } = useTranslation('tools');
  const pf = usePrivacyFormat();
  const axis = useYearAxis(points[points.length - 1]?.year ?? 0);

  return (
    <div className="h-44">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={MARGIN}>
          <XAxis
            dataKey="year"
            tickLine={false}
            axisLine={false}
            tick={AXIS}
            tickFormatter={axis.format}
            ticks={axis.ticks}
          />
          <YAxis
            width={52}
            tickLine={false}
            axisLine={false}
            tick={AXIS}
            tickFormatter={(v: number) => pf.axis(formatEur(v, { compact: true }))}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            labelFormatter={axis.label}
            formatter={(value, name) => [pf.amount(formatEur(chartNumber(value), EURO)), name]}
          />
          <Line
            dataKey="worstFirst"
            name={t('monteCarlo.ordering.worstFirst')}
            stroke="var(--negative)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
          <Line
            dataKey="bestFirst"
            name={t('monteCarlo.ordering.bestFirst')}
            stroke="var(--c-cash)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
});

/** The width under which the four columns stop fitting; the table's own declared one. */
const CALIBRATION_MIN_WIDTH = 30 * 16;

/** One row per withdrawal rate, on the very same markets, with the reader's own marked. */
const CalibrationTable = memo(function CalibrationTable({
  rows,
  current,
}: {
  rows: CalibrationRow[];
  current: number;
}) {
  const { t } = useTranslation('tools');
  // Measured on this box and not on the window: from `md` up the sidebar takes 248px,
  // so a 768px window leaves less room here than a 700px one does.
  const { ref, narrow } = useNarrowerThan(CALIBRATION_MIN_WIDTH);
  if (narrow) {
    /* At 390px the card hid 164px of this table and severed seven of its texts, among
       them the success rate: « 96 % » was cut at 3px. As a record the rate and the
       withdrawal it buys share the first line, and the two columns that followed drop
       underneath in the order they had, with their names drawn rather than hidden: a
       percentage and a euro amount under each other say nothing about which is which. */
    return (
      <div ref={ref}>
        <RecordList label={t('monteCarlo.table.title')}>
          {rows.map((row) => {
            const picked = Math.abs(row.ratePct - current) < 0.25;
            return (
              <RecordCard
                key={row.ratePct}
                className={clsx(picked && 'bg-brand-soft')}
                title={
                  <span className={clsx('text-sm tnum', picked && 'font-medium text-ink')}>
                    {formatPercent(row.ratePct, 1)}
                    {picked && (
                      <span className="ml-2 text-xs font-normal text-ink-faint">
                        {t('monteCarlo.table.current')}
                      </span>
                    )}
                  </span>
                }
                amount={
                  <RecordFact
                    label={t('monteCarlo.table.withdrawal')}
                    className={clsx('text-sm tnum', picked && 'font-medium text-ink')}
                  >
                    <Money>{formatEur(row.withdrawal, EURO)}</Money>
                  </RecordFact>
                }
              >
                <div className="mt-1.5 space-y-1 text-xs">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 break-words text-ink-faint">
                      {t('monteCarlo.table.holds')}
                    </span>
                    <span
                      className={clsx('shrink-0 whitespace-nowrap tnum', toneOf(row.successRate))}
                    >
                      {formatPercent(row.successRate * 100, 0)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 break-words text-ink-faint">
                      {t('monteCarlo.table.medianEnd')}
                    </span>
                    <span className="shrink-0 whitespace-nowrap tnum">
                      <Money>{formatEur(row.medianFinal, EURO)}</Money>
                    </span>
                  </div>
                </div>
              </RecordCard>
            );
          })}
        </RecordList>
      </div>
    );
  }
  return (
    <div ref={ref} className="overflow-x-auto">
      <table className="w-full min-w-[30rem] text-sm">
        <thead>
          <tr className="text-xs uppercase tracking-wider text-ink-faint">
            <th className="py-2 text-left font-medium">{t('monteCarlo.table.rate')}</th>
            <th className="py-2 text-right font-medium">{t('monteCarlo.table.withdrawal')}</th>
            <th className="py-2 text-right font-medium">{t('monteCarlo.table.holds')}</th>
            <th className="py-2 text-right font-medium">{t('monteCarlo.table.medianEnd')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const picked = Math.abs(row.ratePct - current) < 0.25;
            return (
              <tr
                key={row.ratePct}
                className={clsx(
                  'border-t border-line',
                  picked && 'bg-brand-soft font-medium text-ink',
                )}
              >
                <td className="py-2 tnum">
                  {formatPercent(row.ratePct, 1)}
                  {picked && (
                    <span className="ml-2 text-xs font-normal text-ink-faint">
                      {t('monteCarlo.table.current')}
                    </span>
                  )}
                </td>
                <td className="py-2 text-right tnum">
                  <Money>{formatEur(row.withdrawal, EURO)}</Money>
                </td>
                <td className={clsx('py-2 text-right tnum', toneOf(row.successRate))}>
                  {formatPercent(row.successRate * 100, 0)}
                </td>
                <td className="py-2 text-right tnum">
                  <Money>{formatEur(row.medianFinal, EURO)}</Money>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
});

/** Nothing owned yet: a sentence and a way out, rather than an empty pair of axes. */
function EmptyWealth() {
  const { t } = useTranslation('tools');
  return (
    <Card className="animate-rise flex flex-col items-start gap-3">
      <h3 className="font-display text-base tracking-tight">{t('monteCarlo.empty.title')}</h3>
      <p className="max-w-[70ch] text-sm text-ink-soft">{t('monteCarlo.empty.body')}</p>
      <Link to="/comptes">
        <Button size="sm">{t('monteCarlo.empty.cta')}</Button>
      </Link>
    </Card>
  );
}

function ChartHead({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="mb-2">
      <h3 className="font-display text-base tracking-tight">{title}</h3>
      <p className="mt-0.5 text-xs text-ink-faint">{hint}</p>
    </div>
  );
}

/**
 * One legend entry. A band gets a square of its own opacity, a curve gets a stroke of
 * the width it is drawn at, so the key is read off the chart rather than decoded.
 */
function Key({ swatch, line, children }: { swatch: string; line?: boolean; children: ReactNode }) {
  return (
    <li className="flex items-center gap-1.5">
      <span
        className={clsx('shrink-0', line ? 'h-0.5 w-4' : 'h-2.5 w-2.5 rounded-[3px]', swatch)}
      />
      {children}
    </li>
  );
}

function Assumption({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="sm:grid sm:grid-cols-[7.5rem_1fr] sm:gap-3">
      <dt className="font-medium text-ink">{term}</dt>
      <dd className="text-ink-soft">{children}</dd>
    </div>
  );
}

/**
 * The starting capital, seeded from the reader's own net worth and editable from there.
 *
 * Laid out to match a slider row rather than borrowing the calculators' big editorial
 * field: the four controls sit on one line and a 2xl figure among three 16px ones reads
 * as a mistake. A plain number input, so no thousands separator, which is the price of
 * letting the reader type into it.
 */
function CapitalField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <span className="text-xs font-medium uppercase tracking-wider text-ink-faint">{label}</span>
      <span className="mt-1 flex items-center gap-1 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-2.5 py-1 focus-within:border-brand">
        <input
          type="number"
          min={0}
          step={10000}
          value={value}
          onChange={(e) => onChange(Math.max(0, Math.round(Number(e.target.value) || 0)))}
          className="no-spinner w-full bg-transparent text-right font-display text-base tracking-tight tnum text-ink focus:outline-none"
        />
        <span className="shrink-0 text-sm text-ink-soft">€</span>
      </span>
      <span className="mt-1 block text-xs text-ink-faint">{hint}</span>
    </label>
  );
}

/**
 * A labelled range input with its current value read out beside the label, and the
 * value repeated in `aria-valuetext` so a screen reader hears "4,0 %" rather than "4".
 */
function Slider({
  label,
  display,
  sub,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  display: string;
  sub?: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wider text-ink-faint">{label}</span>
        <span className="font-display text-base tracking-tight tnum text-ink">{display}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={display}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1.5 w-full accent-[var(--brand)]"
      />
      {sub && <span className="block text-xs tnum text-ink-faint">{sub}</span>}
    </label>
  );
}
