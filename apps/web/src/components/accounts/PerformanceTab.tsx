import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, AreaChart, Line, Tooltip, XAxis, YAxis } from 'recharts';
import {
  isLiabilityAccount,
  isLiabilityCategory,
  STACK_FOLD_KEY,
  type TimeWindow,
} from '@badlen/shared';
import { Card, Loading } from '../ui';
import { GhostBlock, useGhostBlock } from '../ghost/GhostPage';
import { InfoDot } from '../HoverCard';
import { WindowChips } from '../WindowChips';
import {
  OutageDot,
  OutageLegendItem,
  hasOutagePoint,
  outageDash,
  outageSplit,
} from '../OutageMark';
import { SeriesGapNote } from '../PriceFreshness';
import { SeriesAssumptionNote } from '../SeriesAssumptionNote';
import { ViewToggle } from '../NetWorthChartCard';
import { NetWorthStack, type StackBand, type StackPoint } from '../NetWorthStack';
import type { StackAccount } from '../NetWorthOverviewCard';
import { PALETTE } from '../../lib/assetClasses';
import { usePersistentState } from '../../lib/usePersistentState';
import { AXIS, eurAxis, eurTooltip, LINE_CURSOR } from '../../lib/chart';
import { formatEur } from '../../lib/format';
import { SignedEur, SignedPct } from '../SignedFigure';
import { MoneyText, usePrivacyFormat } from '../../lib/privacy';
import { dateLocale, formatDate, readDateFormat, readDefaultWindow } from '../../lib/prefs';
import { useScopePerformance, type PerformanceScope } from './performance';
import { ChartFrame } from '../ChartFrame';
import { ChartTooltip } from '../ChartTooltip';

/**
 * Which of the two readings of a *category's* curve the reader last chose.
 *
 * Its own key, never the wealth card's (`PREF_NW_VIEW_KEY`), because the two are not one
 * question asked twice. Up there the bands are the eight asset categories and the answer
 * is "how is my wealth made up"; here they are the accounts of one category and the answer
 * is "which of my passbooks is which". A reader can perfectly well want the total's curve
 * for their wealth and the bands for their savings, and one shared key would make each of
 * those two gestures silently rewrite the other.
 */
export const PREF_CATEGORY_VIEW_KEY = 'badlen:pref:categoryView';

/**
 * The API's bands as the drawing wants them: named in the reader's language and coloured
 * from the product's palette.
 *
 * Null when there is nothing to read as bands, which is the API's own answer passed
 * through (fewer than two accounts, or fewer than two ever carrying anything over the
 * drawn days) and what keeps the toggle off a curve it would decompose into itself.
 *
 * The hue is the band's rank in the answer, which is the order the API ranked them in --
 * biggest share of the drawing first -- and `PALETTE` holds exactly `MAX_STACK_BANDS`
 * of them, so no two bands of one stack can share one. It does mean an account can change
 * hue when the reader changes window, the ranking being a ranking over the days on
 * screen; the alternative is a hue derived from the account, which on a rotating palette
 * of ten is two accounts in one colour on the same chart. A legend that names every band
 * is worth more than a colour that follows one band between two windows.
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
          : // Two accounts of one category carrying the same name is ordinary -- two
            // Livret A, two PEL -- and the institution is the only thing that tells them
            // apart. Joined here rather than in the API, which sends the two columns.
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
 * That is what lets a reader follow a total down from the wealth curve to Actions & Fonds
 * to their PEA and read the same figure the same way all the way, which is the whole
 * reason the frame around it is a component too (see TabbedDetail).
 *
 * **What the percentage is.** Modified Dietz, `computeWindowChange` in the shared
 * package: the value's move over the window, less the deposits and withdrawals the reader
 * made inside it, over the capital that was really at work — each flow weighted by the
 * share of the period it was there for. It is the same function, on the same flows, as
 * the variation pill under the wealth curve at the top of this screen, and as the
 * monthly returns of the Performance page. One definition, so the day it is corrected it
 * is corrected once. A reader who transfers 1 000 euros in has not performed 1 000
 * euros, and a naive difference of two values is the one thing this block must never show.
 *
 * **When it is withheld.** The flows this rests on are the dated lots, and those exist
 * only on accounts whose value comes from the securities held inside them
 * (`recordsDatedFlows`, and `categoryRecordsDatedFlows` one level up, which asks it of
 * every account filed in the category). A passbook going from 7 500 to 8 000 records
 * neither a deposit nor a month of interest: on the demonstration account the naive
 * reading of the savings category is +5.84 % over a year on a passbook paying 1.7 %, the
 * difference being money paid in. So the curve and the euro variation of the value are
 * still drawn, named as a variation of a value, and the percentage is not shown at all,
 * with one sentence saying why. An honest absence beats a figure nobody can trust.
 */
export function PerformanceTab({ scope }: { scope: PerformanceScope }) {
  const { t } = useTranslation('wealth');
  const [window, setWindow] = useState<TimeWindow>(readDefaultWindow);
  const { data, isLoading } = useScopePerformance(scope, window);
  const level = scope.kind === 'category' ? 'category' : 'account';
  /* The reader's standing answer to "how do I read a category", and the whole of the
     mechanism here. It is the wealth card's pattern (`PREF_NW_VIEW_KEY`) under a key of
     its own, and with the imposition of that card deliberately absent rather than copied:
     there, ticking a second category *is* the request to see two things apart, and the
     card owes the reader an answer to the gesture they just made. A category page carries
     no such gesture -- the reader opened one category, which says nothing about whether
     they want it whole or in parts -- so there is nothing to impose and inventing a
     condition ("impose the bands whenever there are two accounts") would be exactly the
     silent overwrite that card's own docblock exists to refuse. One question at each
     level, one key each, and the reader's hand is the only thing that moves either. */
  const [view, setView] = usePersistentState<'line' | 'stack'>(PREF_CATEGORY_VIEW_KEY, 'line');
  // Two conditions, as one level up: the reader has asked for the composition, and the
  // answer on screen has one to give. A stored preference outlives the data it was set
  // on, so it is read as a wish and never as a fact about the curve now drawn.
  const bands = useCompositionBands(data?.stackAccounts ?? null);
  const stacked = view === 'stack' && bands !== null;
  // Which sentence explains the missing percentage, when there is one to explain: a
  // perimeter whose value is a balance somebody typed, or one that is nothing but debt.
  // Both withhold the ratio for the same reason -- nothing dates the money that moved --
  // and the words are not interchangeable: the passbook sentence was being printed word
  // for word on Prets / passifs, where it told the reader that their mortgage might have
  // earned nothing because the difference could be a transfer.
  const nature: NoReturnNature =
    scope.kind === 'category'
      ? isLiabilityCategory(scope.categoryKey)
        ? 'debt'
        : 'stated'
      : isLiabilityAccount(scope.accountType)
        ? 'debt'
        : 'stated';

  // The figure, its note and its curve drawn from the screen's sample answer while this
  // perimeter's own is on the wire: the card keeps its height either way, but a ring alone
  // in a box that fills with a figure and a chart is still the page changing shape.
  const asGhost = useGhostBlock(isLoading || !data);
  if (asGhost)
    return (
      <GhostBlock label={t('loading')}>
        <PerformanceTab scope={scope} />
      </GhostBlock>
    );

  return (
    // A column, so the chart below can be told to spend whatever height the row hands
    // this card: it shares that height with the ring beside it (`DETAIL_BAND`), and which
    // of the two is the taller depends on the category and on the window.
    <Card className="animate-rise flex flex-col">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg tracking-tight">{t('accounts.perf.title')}</h2>
        {/* One wrapping row for both controls rather than a row each: the window chips
            take the full width of this card on a phone, and a toggle in a box of its own
            would cost a second 44px row before the reader reaches the figure. Left of the
            chips, because this is the only control that changes what the drawing *is*
            rather than which stretch of it is on screen. */}
        <div className="flex flex-wrap items-center gap-2">
          {bands !== null && (
            <ViewToggle
              view={view}
              onChange={setView}
              lineLabel={t('accounts.perf.view.line')}
              stackLabel={t('accounts.perf.view.stack')}
            />
          )}
          <WindowChips
            window={window}
            onChange={setWindow}
            label={t('accounts.perf.windowLabel')}
          />
        </div>
      </div>

      {isLoading || !data ? (
        <Loading label={t('loading')} />
      ) : data.series.length < 2 ? (
        // One point is a value, not a history: there is nothing to measure between and
        // nothing to draw. Which of the two sentences depends on where the history of
        // this scope would come from, because that is what the reader can act on.
        <p className="measure-line text-sm text-ink-soft">
          {t(data.flowsKnown ? 'accounts.perf.tooShort' : `accounts.perf.tooShortStated.${level}`)}
        </p>
      ) : (
        <PerformanceBody
          data={data}
          level={level}
          nature={nature}
          window={window}
          bands={stacked ? bands : null}
        />
      )}
    </Card>
  );
}

/** Why a perimeter has no return to state: a typed balance, or a debt. */
type NoReturnNature = 'stated' | 'debt';

function PerformanceBody({
  data,
  level,
  nature,
  window,
  bands,
}: {
  data: NonNullable<ReturnType<typeof useScopePerformance>['data']>;
  level: 'category' | 'account';
  nature: NoReturnNature;
  window: TimeWindow;
  /** The bands to draw instead of the curve, and null to draw the curve. */
  bands: StackBand[] | null;
}) {
  const { t } = useTranslation('wealth');
  const pf = usePrivacyFormat();
  const dateFmt = readDateFormat();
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
  // What the axis covers, so it can tell whether `1 k €` is still a distinct label at
  // this scale: see `eurAxis`. Read off the series and not off `rows`, which carries a
  // second key holding nulls.
  const span = useMemo<[number, number]>(() => {
    const values = data.series.map((p) => p.value);
    return [Math.min(...values), Math.max(...values)];
  }, [data.series]);
  const marked = hasOutagePoint(data.series);
  const formatTick = (v: string) =>
    dateFmt === 'locale'
      ? new Intl.DateTimeFormat(dateLocale(), { day: '2-digit', month: 'short' }).format(
          new Date(v),
        )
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
        <SignedEur value={abs} className="font-display text-3xl tracking-tight" />
        {/* The ratio, and only where it is one. Beside the euros rather than under them:
            the two are one answer, and the pill is what the reader compares between two
            accounts of very different sizes. Withheld on unknown flows because the move
            of a value that was paid into is not a return, and on a zero invested capital
            because that is a ratio with nothing to divide by. */}
        <SignedPct
          value={flowsKnown && change && Number(change.invested) !== 0 ? change.pct : null}
        />
        <span className="inline-flex items-center gap-1 text-sm text-ink-faint">
          {/* An account younger than the chip is measured over the days it has lived, and
              the sentence names them, as the wealth curve's pill does. */}
          {change?.from
            ? t(flowsKnown ? 'accounts.perf.gainSince' : 'accounts.perf.moveSince', {
                date: formatDate(change.from),
              })
            : t(
                flowsKnown
                  ? window === 'all'
                    ? 'accounts.perf.gainSinceStart'
                    : 'accounts.perf.gainOverPeriod'
                  : window === 'all'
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
            // The same sentence is printed in full under the chart whenever the flows are
            // unknown, and the mark carried it as its accessible name: a screen reader
            // read the paragraph, then read it again off this mark. Hidden rather than
            // removed -- with a mouse it is still the way to those words without
            // scrolling past the curve.
            repeatsVisibleText={!flowsKnown}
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
          a gesture, which is the same bargain the wealth card strikes one level up -- and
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
            <p className="mt-2 measure-note text-xs text-ink-faint">
              <MoneyText>
                {t('netWorth.stack.mismatch', {
                  amount: formatEur(Number(data.stackMismatch.worstEur), { decimals: 0 }),
                  points: data.stackMismatch.points,
                  of: data.stackMismatch.of,
                })}
              </MoneyText>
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
            screen, and that was the single tallest thing in this row -- it made the band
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
            alone -- a passbook, a current account, every perimeter with nothing to divide
            into parts -- the card is as tall as its own content, the percentage resolved to
            zero and the curve was never drawn, under 224 px of blank paper that the
            `min-height` was faithfully reserving. Measured on the demonstration Livret A:
            the box 700 x 224, the container inside it 700 x 0, no `<svg>` at all.
            `h-56 grow` keeps every measurement above (224 alone, 244 on the securities
            category at 1280) and draws the curve in both. */}
          <ChartFrame className="mt-4 h-56 grow" name={t('accounts.perf.title')}>
            <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id="account-perf" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="date" {...AXIS} minTickGap={40} tickFormatter={formatTick} />
              <YAxis
                {...eurAxis(pf, 48, span)}
                // A category of debts is drawn where it belongs, below zero, so the domain
                // is the data's own and never anchored at zero.
                domain={['auto', 'auto']}
              />
              <Tooltip
                cursor={LINE_CURSOR}
                content={<ChartTooltip />}
                labelFormatter={(label) => formatDate(String(label))}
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
            </AreaChart>
          </ChartFrame>

          {marked && (
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ink-soft">
              <OutageLegendItem color="var(--ink)" />
            </ul>
          )}
        </>
      )}

      {/* Under the chart and not in a tooltip: a reader who cannot be shown a return has
          to be told so where the missing figure would have been, and told once. */}
      {!flowsKnown && (
        <p className="mt-3 measure-note text-xs text-ink-faint">
          {t(`accounts.perf.noReturn.${nature}.${level}`)}
        </p>
      )}
      <SeriesGapNote gap={data.seriesGap} />
      <SeriesAssumptionNote assumption={data.seriesAssumption} />
    </>
  );
}
