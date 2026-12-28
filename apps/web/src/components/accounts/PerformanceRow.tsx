import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, AreaChart, Line, Tooltip, XAxis, YAxis } from 'recharts';
import {
  isLiabilityAccount,
  isLiabilityCategory,
  recordsDatedFlows,
  STACK_FOLD_KEY,
} from '@badlen/shared';
import { Card, Loading } from '../ui';
import { LoadError } from '../LoadError';
import { GhostBlock, useGhostBlock } from '../ghost/GhostPage';
import { InfoDot } from '../HoverCard';
import { WindowSelect } from '../WindowSelect';
import {
  OutageDot,
  OutageLegendItem,
  hasOutagePoint,
  outageDash,
  outageSplit,
} from '../OutageMark';
import { SeriesGapNote } from '../PriceFreshness';
import { SeriesAssumptionNote } from '../SeriesAssumptionNote';
import { curveViews, ViewToggle } from '../NetWorthChartCard';
import { NetWorthStack, type StackBand, type StackPoint } from '../NetWorthStack';
import { changeRate, type StackAccount } from '../NetWorthOverviewCard';
import { PALETTE } from '../../lib/assetClasses';
import { usePersistentState } from '../../lib/usePersistentState';
import { AXIS, eurAxis, eurTooltip, LINE_CURSOR, TIME_AXIS, timeTicks } from '../../lib/chart';
import { formatEur } from '../../lib/format';
import { SignedEur, SignedPct } from '../SignedFigure';
import { MoneyText, usePrivacyFormat } from '../../lib/privacy';
import {
  dateFormatter,
  dateLocale,
  formatDate,
  readDateFormat,
  readDefaultWindow,
} from '../../lib/preferences';
import { useScopePerformance, type PerformanceScope } from './performance';
import { overWindow, type Period } from '../../lib/period';
import {
  ChartMarkers,
  MarkersFilter,
  MarkersToggle,
  MarkerTrack,
  useChartMarkers,
  type Markers,
} from '../timeline/ChartMarkers';
import { ChartFrame } from '../ChartFrame';
import { ChartTooltip } from '../ChartTooltip';
import { BY_DATE, seriesData, wholeEur } from '../../lib/chartData';

/**
 * Which of the two readings of a *category's* curve the reader last chose.
 *
 * Its own key, never the wealth card's (`PREF_NW_VIEW_KEY`): up there the bands answer
 * "how is my wealth made up", here they answer "which of my passbooks is which". A reader
 * can want the total's curve for one and the bands for the other, and a shared key would
 * make each gesture silently rewrite the other.
 */
export const PREF_CATEGORY_VIEW_KEY = 'badlen:pref:categoryView';

/**
 * The API's bands as the drawing wants them: named in the reader's language and coloured
 * from the product's palette. Null when there is nothing to read as bands, which keeps the
 * toggle off a curve it would decompose into itself.
 *
 * The hue is the band's rank in the answer, and `PALETTE` holds exactly `MAX_STACK_BANDS`
 * of them, so no two bands of one stack share one. It does mean an account can change hue
 * with the window; the alternative is a hue derived from the account, which on a rotating
 * palette is two accounts in one colour on the same chart.
 */
function useCompositionBands(accounts: StackAccount[] | null): StackBand[] | null {
  const { t } = useTranslation('wealth');
  return useMemo(() => {
    if (!accounts || accounts.length < 2) return null;
    return accounts.map((it, i) => ({
      key: it.key,
      label:
        it.name === null
          ? t('netWorth.stack.folded', { count: it.accounts })
          : // Two accounts of one category carrying the same name is ordinary, and the
            // institution is the only thing that tells them apart.
            [it.name, it.institution].filter(Boolean).join(' · '),
      color: it.key === STACK_FOLD_KEY ? 'var(--c-other)' : PALETTE[i % PALETTE.length]!,
      archived: it.archived,
      staleFrom: it.staleFrom,
    }));
  }, [accounts, t]);
}

/**
 * The Performance tab, at both levels of the accounts screen.
 *
 * One component for a category and for one account, because it is one question asked at
 * two scales: what did this pot do, once what its owner paid into it is taken back out.
 *
 * **What the percentage is.** Modified Dietz, `computeWindowChange` in the shared package:
 * the value's move over the window less the deposits and withdrawals made inside it, over
 * the capital really at work, each flow weighted by the share of the period it was there
 * for. The same function, on the same flows, as the pill under the wealth curve and the
 * monthly returns of the Performance page. A reader who transfers money in has not
 * performed it, and a naive difference of two values is what this block must never show.
 *
 * **When it is withheld.** The flows this rests on are the dated lots, which exist only on
 * accounts whose value comes from the securities held inside them (`recordsDatedFlows`,
 * and `categoryRecordsDatedFlows` one level up). A passbook records neither a deposit nor
 * a month of interest, so the naive reading of a savings category is the money paid into
 * it. The curve and the euro variation are still drawn, named as a variation of a value,
 * and the percentage is not shown at all, with one sentence saying why.
 */
export function PerformanceRow({ scope }: { scope: PerformanceScope }) {
  const { t } = useTranslation('wealth');
  const [period, setPeriod] = useState<Period>(() => overWindow(readDefaultWindow()));
  const { data, isLoading, failure } = useScopePerformance(scope, period);
  const level = scope.kind === 'category' ? 'category' : 'account';
  const markers = useChartMarkers(scope.kind === 'account' ? scope.accountId : null);
  /* The wealth card's pattern (`PREF_NW_VIEW_KEY`) under a key of its own, and with that
     card's imposition deliberately absent: there, ticking a second category *is* the
     request to see two things apart. Opening one category says nothing about whether the
     reader wants it whole or in parts, so there is nothing to impose and inventing a
     condition would be the silent overwrite the other docblock refuses. */
  const [view, setView] = usePersistentState<'line' | 'stack'>(PREF_CATEGORY_VIEW_KEY, 'line');
  // Two conditions, as one level up: the reader has asked for the composition, and the
  // answer on screen has one to give. A stored preference outlives the data it was set on.
  const bands = useCompositionBands(data?.stackAccounts ?? null);
  const stacked = view === 'stack' && bands !== null;
  // Which sentence explains the missing percentage: a perimeter whose value is a typed
  // balance, or one that is nothing but debt. Both withhold the ratio because nothing
  // dates the money that moved, but the words are not interchangeable.
  const nature: NoReturnNature =
    scope.kind === 'category'
      ? isLiabilityCategory(scope.categoryKey)
        ? 'debt'
        : 'stated'
      : isLiabilityAccount(scope.accountType)
        ? 'debt'
        : recordsDatedFlows(scope.accountType)
          ? 'unqualified'
          : 'stated';

  /* A balance somebody typed has no performance to report: the card says what it draws.
     A category keeps the name, since it can mix both kinds. */
  const title = t(
    level === 'account' && nature === 'stated'
      ? 'accounts.perf.titleStated'
      : 'accounts.perf.title',
  );

  // Drawn from the screen's sample answer while this perimeter's own is on the wire: a
  // ring alone in a box that fills with a figure and a chart is the page changing shape.
  const asGhost = useGhostBlock(!failure && (isLoading || !data));
  if (asGhost)
    return (
      <GhostBlock label={t('loading')}>
        <PerformanceRow scope={scope} />
      </GhostBlock>
    );

  return (
    // A column, so the chart below spends whatever height the row hands this card: which
    // of it and the ring beside it is the taller depends on the category and the window.
    <Card className="animate-rise flex flex-col">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg tracking-tight">{title}</h2>
        {/* One wrapping row for both controls rather than a row each, which would cost a
            second 36px row before the reader reaches the figure. Left of the chips,
            because this is the only control that changes what the drawing *is*. */}
        <div className="flex flex-wrap items-center gap-2">
          {bands !== null && (
            <ViewToggle
              view={view}
              onChange={setView}
              options={curveViews(t('accounts.perf.view.line'), t('accounts.perf.view.stack'))}
            />
          )}
          <WindowSelect
            period={period}
            onChange={setPeriod}
            label={t('accounts.perf.windowLabel')}
          />
          <MarkersToggle m={markers} id="account-markers" />
        </div>
      </div>
      <MarkersFilter m={markers} id="account-markers" />

      {failure ? (
        <LoadError inline {...failure} />
      ) : isLoading || !data ? (
        <Loading label={t('loading')} />
      ) : data.series.length < 2 ? (
        // One point is a value, not a history. Which sentence depends on where the
        // history of this scope would come from, since that is what the reader can act on.
        <p className="measure-line text-sm text-ink-soft">
          {t(data.flowsKnown ? 'accounts.perf.tooShort' : `accounts.perf.tooShortStated.${level}`)}
        </p>
      ) : (
        <PerformanceBody
          data={data}
          level={level}
          nature={nature}
          period={period}
          bands={stacked ? bands : null}
          markers={markers}
          title={title}
        />
      )}
    </Card>
  );
}

/** Why a perimeter has no return to state: a typed balance, or a debt. */
type NoReturnNature = 'stated' | 'debt' | 'unqualified';

function PerformanceBody({
  data,
  level,
  nature,
  period,
  bands,
  markers,
  title,
}: {
  markers: Markers;
  title: string;
  data: NonNullable<ReturnType<typeof useScopePerformance>['data']>;
  level: 'category' | 'account';
  nature: NoReturnNature;
  period: Period;
  /** The bands to draw instead of the curve, and null to draw the curve. */
  bands: StackBand[] | null;
}) {
  const { t } = useTranslation('wealth');
  const pf = usePrivacyFormat();
  const dateFmt = readDateFormat();
  const wholeHistory = period.kind === 'window' && period.window === 'all';
  const { change, flowsKnown } = data;
  // The gain when the flows are known, and the plain move of the value when they are
  // not. Same arithmetic either way: `computeWindowChange` subtracts a contribution of
  // zero when it was handed none, so this is the difference between the two ends of the
  // curve. What changes is what it is allowed to be called.
  //
  // Null rather than zero when there is no change at all, for the same reason the wealth
  // card stopped coercing it: an account with a single stored point has not been flat,
  // it has not been measured twice.
  const abs = change ? Number(change.abs) : null;
  const contributions = Number(change?.contributions ?? 0);

  // The dashed overlay carrying the points taken while a source was down, the same
  // second key the wealth curve uses, so a hole left by an outage cannot read as a fall.
  const rows = useMemo(() => outageSplit(data.series, (p) => p.value), [data.series]);
  // What the axis covers, so it can tell whether `1 k€` is still a distinct label at
  // this scale: see `eurAxis`. Read off the series and not off `rows`, which carries a
  // second key holding nulls.
  const span = useMemo<[number, number]>(() => {
    const values = data.series.map((p) => p.value);
    return [Math.min(...values), Math.max(...values)];
  }, [data.series]);
  const marked = hasOutagePoint(data.series);
  const formatTick = (v: number) =>
    dateFmt === 'locale'
      ? dateFormatter(dateLocale(), {
          day: '2-digit',
          month: 'short',
          timeZone: 'UTC',
        }).format(new Date(v))
      : formatDate(v, dateFmt);
  const stackPoints = useMemo<StackPoint[]>(
    () => data.series.map((p) => ({ ...p, parts: p.byAccount ?? {} })),
    [data.series],
  );
  // What the legend takes its shares of: the bands' own total at the last drawn point,
  // and not the figure above, which on a category of debts is the same number with the
  // other sign. The stack is a stack of what the bands are worth.
  const latestGross = useMemo(() => {
    const last = data.series[data.series.length - 1]?.byAccount ?? {};
    return Object.values(last).reduce((acc, v) => acc + v, 0);
  }, [data.series]);

  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <SignedEur
          value={abs}
          neutral={!flowsKnown}
          className="font-display text-3xl tracking-tight"
        />
        {/* The ratio, and only where it is one. Beside the euros rather than under them:
            the two are one answer, and the pill is what the reader compares between two
            accounts of very different sizes. Withheld on unknown flows because the move
            of a value that was paid into is not a return, and on a zero invested capital
            because that is a ratio with nothing to divide by. */}
        <SignedPct value={flowsKnown ? changeRate(change) : null} />
        <span className="inline-flex items-center gap-1 text-sm text-ink-faint">
          {/* An account younger than the chip is measured over the days it has lived, and
              the sentence names them, as the wealth curve's pill does. */}
          {change?.from
            ? t(flowsKnown ? 'accounts.perf.gainSince' : 'accounts.perf.moveSince', {
                date: formatDate(change.from),
              })
            : t(
                flowsKnown
                  ? wholeHistory
                    ? 'accounts.perf.gainSinceStart'
                    : 'accounts.perf.gainOverPeriod'
                  : wholeHistory
                    ? 'accounts.perf.moveSinceStart'
                    : 'accounts.perf.moveOverPeriod',
              )}
          <InfoDot
            title={t(flowsKnown ? 'accounts.perf.method.title' : 'accounts.perf.noReturn.title')}
            text={t(
              flowsKnown
                ? 'accounts.perf.method.text'
                : `accounts.perf.noReturn.${nature}.${level}`,
            )}
          />
        </span>
      </div>

      {/* Whole euros: the amount is named inside a sentence, where cents are noise. */}
      {flowsKnown && contributions !== 0 && (
        <p className="mt-1.5 text-xs text-ink-soft">
          <MoneyText>
            {t(contributions > 0 ? 'accounts.perf.exDeposits' : 'accounts.perf.exWithdrawals', {
              amount: formatEur(Math.abs(contributions), { decimals: 0 }),
            })}
          </MoneyText>
        </p>
      )}

      {/* The two readings of one curve, at this level: what the pot is worth, and the
          accounts it is made of. The curve is the default and the bands are the answer to
          a gesture, which is the same bargain the wealth card strikes one level up, and
          the drawing is literally the same component, handed accounts where that card
          hands it categories.

          The bands add up to the curve rather than to a second opinion of it: the API
          values each account with `historyValuer`, the rule the stored history itself is
          written with, on exactly the days this curve is drawn on. So the top of the stack
          is the figure above it, and a reader who clicks down into one of these accounts
          meets the band they were just looking at. */}
      {bands !== null ? (
        <>
          <NetWorthStack
            points={stackPoints}
            bands={bands}
            gradientId="category-perf-stack"
            chartHeightClass="mt-4 h-56 grow"
            formatTick={formatTick}
            name={t('accounts.perf.view.stack')}
            totalLabel={t('accounts.perf.tooltipLabel')}
            // A category holds either things owned or debts and never both, so its net and
            // its gross are one figure: there is no gap here that could be a debt, and any
            // difference between the line and the top of the stack is the stored history and
            // the accounts disagreeing. Naming that a debt would be naming the wrong thing.
            net={false}
            latestGross={latestGross}
          />
          {/* The one thing a stack may not do in silence: fail to add up to the figure
              above it. The bands are recomputed from the balances and the prices, the curve
              is read off the stored points, and where the two sources do not reach equally
              far back the top of the stack parts company with the line over it. Said in
              words rather than drawn as a residual band, because the residual goes both
              ways and a negative band in a stack of positives is drawn under the axis,
              where it reads as a debt. */}
          {data.stackMismatch && (
            <p className="mt-2 measure-note flex items-baseline gap-1 text-xs text-ink-faint">
              <MoneyText>
                {t('netWorth.stack.mismatch', {
                  amount: formatEur(Number(data.stackMismatch.worstEur), { decimals: 0 }),
                  points: data.stackMismatch.points,
                  of: data.stackMismatch.of,
                })}
              </MoneyText>
              <InfoDot text={t('netWorth.stack.mismatchWhy')} />
            </p>
          )}
        </>
      ) : (
        <>
          {/* The same 11 px ticks, 40 px minimum gap and 48 px axis as the wealth curve above
            it: those are the numbers that keep a six-figure amount and a date legible side
            by side inside a card on a 390 px screen.

            224 px, one value rather than a phone one and a desktop one. That is what a
            phone was already given; the `sm:h-72` above it spent 288 px on every wider
            screen, and that was the single tallest thing in this row: it made the band
            514 px on the securities category at 1280 against 422 for the ring beside it.
            224 px is what the curve is worth reading at, and `grow` is what takes it back
            up when the ring is the taller of the two, which happens at 1920 where this
            card's own text wraps less (measured: 386 px of content against 422). So the row
            is as tall as the taller block needs and no taller, and the reader gets a bigger
            chart exactly where there is room for one rather than everywhere.

            A height and `grow`, never a floor and `flex-1`, and that is the whole of the
            bug this card had on a passbook. `flex-1` is `flex-basis: 0`, and a flex item
            whose basis is zero has no definite height for a percentage child to resolve
            against unless the flex container itself has one; `ChartFrame` puts a
            `height: 100%` container inside. Where the ring stands beside this card the row
            gives the card a height and the percentage resolved; where this card stands
            alone, a passbook, a current account, every perimeter with nothing to divide
            into parts, the card is as tall as its own content, the percentage resolved to
            zero and the curve was never drawn, under 224 px of blank paper that the
            `min-height` was faithfully reserving. Measured on the demonstration Livret A:
            the box 700 x 224, the container inside it 700 x 0, no `<svg>` at all.
            `h-56 grow` keeps every measurement above (224 alone, 244 on the securities
            category at 1280) and draws the curve in both. */}
          <ChartFrame
            className="mt-4 h-56 grow"
            name={title}
            data={seriesData(data.series, BY_DATE, [
              {
                name: t('accounts.perf.tooltipLabel'),
                value: (p) => p.value,
                format: wholeEur,
                relative: true,
              },
            ])}
          >
            <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id="account-perf" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                {...TIME_AXIS}
                {...AXIS}
                ticks={timeTicks(rows)}
                minTickGap={40}
                tickFormatter={formatTick}
              />
              <YAxis
                {...eurAxis(pf, 48, span)}
                // A category of debts is drawn where it belongs, below zero, so the domain
                // is the data's own and never anchored at zero.
                domain={['auto', 'auto']}
              />
              <Tooltip
                isAnimationActive={false}
                cursor={LINE_CURSOR}
                content={<ChartTooltip />}
                labelFormatter={(label) => formatDate(Number(label))}
                formatter={eurTooltip(t('accounts.perf.tooltipLabel'))}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke="var(--brand)"
                strokeWidth={2}
                fill="url(#account-perf)"
                // The band hangs under the curve, whatever sign the curve has. Recharts
                // fills from zero by default, and zero is off the top of the plot on a
                // category of debts: the wash then filled everything *above* the line and
                // read as the quantity, when the quantity is the line. Measured on the
                // demonstration loans, whose domain runs from -165 k to -153 k.
                baseValue="dataMin"
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="outageValue"
                stroke="var(--ink)"
                strokeWidth={2}
                strokeDasharray={outageDash}
                dot={<OutageDot stroke="var(--ink)" />}
                activeDot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
              <ChartMarkers m={markers} />
            </AreaChart>
          </ChartFrame>
          <MarkerTrack m={markers} />

          {marked && (
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ink-soft">
              <OutageLegendItem color="var(--ink)" />
            </ul>
          )}
        </>
      )}

      {/* Under the chart and not in a tooltip: a reader who cannot be shown a return has
          to be told so where the missing figure would have been. One line here, and why
          behind the mark on the figure above, which carries the whole sentence. */}
      {!flowsKnown && (
        <p className="mt-3 measure-note text-xs text-ink-faint">
          {t(`accounts.perf.noReturn.${nature}.short`)}
        </p>
      )}
      <SeriesGapNote gap={data.seriesGap} />
      <SeriesAssumptionNote assumption={data.seriesAssumption} />
    </>
  );
}
