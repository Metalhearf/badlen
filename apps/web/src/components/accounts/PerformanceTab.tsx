import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Area, AreaChart, Line, Tooltip, XAxis, YAxis } from 'recharts';
import { isLiabilityAccount, isLiabilityCategory, type TimeWindow } from '@badlen/shared';
import { Card, Loading } from '../ui';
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
import { AXIS, eurAxis, eurTooltip, LINE_CURSOR, TOOLTIP_STYLE } from '../../lib/chart';
import { formatEur, formatPercent, signClass } from '../../lib/format';
import { Money, MoneyText, usePrivacyFormat } from '../../lib/privacy';
import { dateLocale, formatDate, readDateFormat, readDefaultWindow } from '../../lib/prefs';
import { useScopePerformance, type PerformanceScope } from './performance';
import { ChartFrame } from '../ChartFrame';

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

  // No curve means the card holds a heading, its period chips and one sentence, and
  // nothing in there wants a metre of width. It then takes the width of the widest of
  // the three instead of the width of the chart it is not drawing.
  const nothingToDraw = !isLoading && !!data && data.series.length < 2;

  return (
    // A column, so the chart below can be told to spend whatever height the row hands
    // this card: it shares that height with the ring beside it (`DETAIL_BAND`), and which
    // of the two is the taller depends on the category and on the window.
    <Card className={clsx('animate-rise flex flex-col', nothingToDraw && 'measure-card')}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg tracking-tight">{t('accounts.perf.title')}</h2>
        <WindowChips window={window} onChange={setWindow} label={t('accounts.perf.windowLabel')} />
      </div>

      {isLoading || !data ? (
        <Loading label={t('loading')} />
      ) : data.series.length < 2 ? (
        // One point is a value, not a history: there is nothing to measure between and
        // nothing to draw. Which of the two sentences depends on where the history of
        // this scope would come from, because that is what the reader can act on.
        <p className="measure text-sm text-ink-soft">
          {t(data.flowsKnown ? 'accounts.perf.tooShort' : `accounts.perf.tooShortStated.${level}`)}
        </p>
      ) : (
        <PerformanceBody data={data} level={level} nature={nature} window={window} />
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
}: {
  data: NonNullable<ReturnType<typeof useScopePerformance>['data']>;
  level: 'category' | 'account';
  nature: NoReturnNature;
  window: TimeWindow;
}) {
  const { t } = useTranslation('wealth');
  const pf = usePrivacyFormat();
  const dateFmt = readDateFormat();
  const { change, flowsKnown } = data;
  // The gain when the flows are known, and the plain move of the value when they are
  // not. Same arithmetic either way: `computeWindowChange` subtracts a contribution of
  // zero when it was handed none, so this is the difference between the two ends of the
  // curve. What changes is what it is allowed to be called.
  const abs = Number(change?.abs ?? 0);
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

  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className={clsx('tnum font-display text-3xl tracking-tight', signClass(abs))}>
          {abs >= 0 ? '+' : ''}
          <Money>{formatEur(abs)}</Money>
        </p>
        {/* The ratio, and only where it is one. Beside the euros rather than under them:
            the two are one answer, and the pill is what the reader compares between two
            accounts of very different sizes. */}
        {flowsKnown && change && (
          <span
            className={clsx(
              'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tnum',
              // Neutral ground, coloured figure: see `AssetsTable`. A wash of the accent
              // the figure is written in cannot clear 4.5:1 on every palette.
              'bg-surface-2',
              change.pct >= 0 ? 'text-positive' : 'text-negative',
            )}
          >
            {change.pct >= 0 ? '+' : '-'}
            {formatPercent(Math.abs(change.pct), 2)}
          </span>
        )}
        <span className="inline-flex items-center gap-1 text-sm text-ink-faint">
          {t(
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
            contentStyle={TOOLTIP_STYLE}
            labelFormatter={(label) => formatDate(String(label))}
            formatter={eurTooltip(pf, t('accounts.perf.tooltipLabel'))}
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

      {/* Under the chart and not in a tooltip: a reader who cannot be shown a return has
          to be told so where the missing figure would have been, and told once. */}
      {!flowsKnown && (
        <p className="mt-3 measure text-xs text-ink-faint">
          {t(`accounts.perf.noReturn.${nature}.${level}`)}
        </p>
      )}
      <SeriesGapNote gap={data.seriesGap} />
      <SeriesAssumptionNote assumption={data.seriesAssumption} />
    </>
  );
}
