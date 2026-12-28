import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, AreaChart, Line, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, Chip, fitFigure, Select, type SelectOption } from './ui';
import { OutageDot, OutageLegendItem, hasOutagePoint, outageDash, outageSplit } from './OutageMark';
import { IconChartArea, IconLineChart, type AppIcon } from './icons';
import { PrivacyToggleButton } from './PrivacyToggle';
import { NetWorthStack, type StackBand, type StackPoint } from './NetWorthStack';
import { CATEGORY_COLOR, categoryLabel } from '../lib/assetClasses';
import { AXIS, eurAxis, eurTooltip, LINE_CURSOR, TIME_AXIS, timeTicks } from '../lib/chart';
import { formatEur } from '../lib/format';
import { BY_DATE, seriesData, wholeEur } from '../lib/chartData';
import { SignedEur, SignedPct, signedEurText } from './SignedFigure';
import { Money, MoneyText, usePrivacyFormat } from '../lib/privacy';
import { dateFormatter, dateLocale, readDateFormat, formatDate } from '../lib/preferences';
import { usePersistentState } from '../lib/usePersistentState';
import type { Period } from '../lib/period';
import {
  ChartMarkers,
  MarkersFilter,
  MarkersToggle,
  MarkerTrack,
  type Markers,
} from './timeline/ChartMarkers';
import { jumpAt } from '../lib/timeline';
import { ChartFrame } from './ChartFrame';
import { ChartTooltip } from './ChartTooltip';

/** One of the two quantities the wealth curve can be: what is owned, or what is left. */
export type Reading = 'net' | 'gross';

/**
 * Which of the two readings a drawing can honestly offer, and whether the one on screen
 * is the reader's own pick or the one left standing. See `readingsOf`.
 */
export interface ReadingOffer {
  net: boolean;
  gross: boolean;
  /** True when the reading shown is not the one the reader picked. */
  forced: boolean;
}

/**
 * What a selection lets the card offer, and which reading it therefore shows.
 *
 * `net` is a claim about debts, so it may only be offered where the debts are inside what
 * is drawn. On the whole wealth they always are, zero of them included: "less what you
 * owe" is a true sentence for a reader who owes nothing, and the product opens on it.
 * Under a filter they are there only if the ticked set carries one, and that is the
 * contradiction the pair of labels was quietly showing: a curve filtered to two asset
 * categories has already put the debts outside the drawing, so an entry offering to
 * subtract them offers a subtraction the filter has forbidden. What it answered with was
 * the gross figure under the other name, which is the one thing a reader must never be
 * handed.
 *
 * `gross` is a claim about what is owned, so it needs something owned. A set that is
 * nothing but loans is worth zero gross on every day by construction, the API's
 * `sumOfCategories` keeping the positive side only, so the entry would draw a flat line
 * at nought under a heading naming a wealth.
 *
 * Both are offered to a reader with nothing on screen at all, which is the one case the
 * two rules above would refuse together: a menu that refuses its every entry is a control
 * nobody can leave.
 *
 * Asked by the caller and not inside the card, because the figure over the curve and the
 * variation under it are read the same way as the curve: one answer, used three times.
 */
export function readingsOf(
  chosen: Reading,
  shown: {
    /** Whether anything on screen is owned: the gross of the day, or of any drawn point. */
    assets: boolean;
    /** Whether anything on screen is owed, today or on a drawn point. */
    debts: boolean;
    /** Whether a category filter is narrowing the drawing. Null categories are no filter. */
    filtered: boolean;
  },
): { reading: Reading; readings: ReadingOffer } {
  const net = !shown.filtered || shown.debts;
  const gross = shown.assets;
  // Neither, which is a reader whose selection holds nothing at all. Offering both leaves
  // the control usable and claims nothing: the two readings of nothing are one zero.
  const offered = net || gross ? { net, gross } : { net: true, gross: true };
  const reading: Reading = offered[chosen] ? chosen : chosen === 'net' ? 'gross' : 'net';
  return { reading, readings: { ...offered, forced: reading !== chosen } };
}

/** Which of the two views of the curve the reader last chose, kept where the window
 * preference is kept: the selector beside it survives a reload too.
 *
 * The view and the reading are two different questions and the words for them are kept
 * apart throughout this file: a view is the shape the curve is drawn in, a `Reading` is
 * which quantity is drawn. */
// A new key: the old one stored the stack default on every first visit, not a choice.
export const PREF_NW_VIEW_KEY = 'badlen:pref:netWorthChartView';

/**
 * The view the reader asked for *against* an imposition, and the selection it was asked
 * against, as `{ selection, view }`.
 *
 * Never folded into the key above, because the two are not the same statement: one is how
 * this reader likes to read a curve, the other how they want to read *this* selection.
 * Folding them would let one filter rewrite a standing preference made elsewhere.
 *
 * It needs no cleaning up: naming the selection it belongs to is what makes it stop
 * applying the moment the reader ticks another set.
 */
export const PREF_NW_VIEW_OVERRIDE_KEY = 'badlen:pref:netWorthViewFor';

// Shared net-worth card: net/gross Select + variation pill + area chart.
// The right-side header controls (category filter, window chips, ...) differ
// per page and are passed in via `controls`; `note` is an optional message
// rendered between the pill and the chart.
export function NetWorthChartCard({
  mode,
  onModeChange,
  readings = { net: true, gross: true, forced: false },
  netWorthValue,
  changeAbs,
  changePct,
  changeContributions = 0,
  changeFrom = null,
  period,
  chartData,
  stackCategories,
  selectedCategories = null,
  gradientId,
  chartHeightClass,
  showDots = false,
  controls,
  note,
  className,
  markers,
  busy = false,
}: {
  /** The answer on screen is the previous window's, kept while the new one loads. */
  busy?: boolean;
  /**
   * The reader's markers, drawn on the line view. Handed in rather than fetched here, so
   * the card stays a drawing of what it is given.
   */
  markers?: Markers;
  /** The reading on screen. `readingsOf` is what decides it from the reader's own pick. */
  mode: Reading;
  /**
   * The reader's pick, and only ever that: an entry the menu refuses never reaches it, so
   * a filter can force the drawing for a minute without rewriting what was chosen before
   * it. Taking the filter off brings the pick back.
   */
  onModeChange: (m: Reading) => void;
  /**
   * What the menu may offer and why, from `readingsOf`. The default is the pair with
   * nothing to say against either of them, for a caller holding one series and no filter.
   */
  readings?: ReadingOffer;
  netWorthValue: string;
  /**
   * The gain: what the value did over the window, less the two figures below.
   *
   * Null when there is no measured change to state, a portfolio with a single stored
   * point has not been flat, it has not been observed twice, and `+0,00 €` would assert an
   * absence as a stability. `SignedFigure` writes null as a dash.
   */
  changeAbs: number | null;
  /**
   * The same move as a rate, and null where there is no rate to state: no change at
   * all, or a change whose invested capital is zero (`WindowChange.invested`), which is
   * a ratio with nothing to divide by rather than a return of nought.
   */
  changePct: number | null;
  /**
   * What the reader themselves paid in over the window (negative when they took money
   * out), already excluded from the two figures above, and named under them when there is
   * one: a number that changes without saying why stops being believed.
   */
  changeContributions?: number;
  /**
   * The day the two figures are really measured from, when the history does not reach
   * back to the start of the window the reader pressed; null when it does. The label
   * under them names that day rather than the window. See `from` on `WindowChange`.
   */
  changeFrom?: string | null;
  period: Period;
  /**
   * `incomplete` says the point was taken while at least one line had no price, so its
   * figure is understated for good. The curve draws such a point apart instead of
   * letting the dip it leaves read as a fall that happened.
   */
  chartData: {
    date: string;
    value: number;
    incomplete: boolean;
    byCat?: Record<string, number>;
    /** Owed on the loans linked to the properties, drawn out of the real-estate band. */
    secured?: number;
  }[];
  /**
   * The asset categories the drawn points can be taken apart into, in the order the API
   * lists them. Null or shorter than two means there is nothing to decompose, and the
   * second view is not offered rather than offered and empty.
   */
  stackCategories?: string[] | null;
  /**
   * The categories the drawn curve is filtered to, as the answer reports them, and null
   * for the whole wealth. Ticking a second one is a request to see the two apart, which is
   * what `imposedBy` below reads it for.
   *
   * The set and not a boolean or a key: "more than one is a request" is a rule about the
   * reader's gesture, so it is decided here once rather than by each page that draws this
   * card.
   */
  selectedCategories?: string[] | null;
  gradientId: string;
  chartHeightClass: string;
  showDots?: boolean;
  controls?: ReactNode;
  note?: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation('wealth');
  const pf = usePrivacyFormat();
  const dateFmt = readDateFormat();
  const locale = dateLocale();
  /* Three states, and keeping them apart is the whole of this block: `chosen` is what the
     reader decided freely and what survives a reload, `imposedBy` is the selection that
     decides for them (ticking a second category is asking to see the categories apart),
     and `overridden` is the reader's hand *during* that imposition.

     The imposition must not become the choice, so `setChosen` is only reached when nothing
     is imposing: otherwise filtering to two categories for a minute would leave bands on
     the whole wealth for ever after.

     The override wins for as long as that selection lasts, reload included, because the
     selection is itself a stored preference. Changing the selection is a new question, so
     the override is filed under the selection it answers, sorted so that the same two
     boxes ticked in either order are the same question. */
  // The line until the reader says otherwise: the line is framed on its own range, which
  // is what shows movement; the stack is drawn from zero, which is what shows proportions.
  const [chosen, setChosen] = usePersistentState<'line' | 'stack'>(PREF_NW_VIEW_KEY, 'line');
  const [override, setOverride] = usePersistentState<{
    selection: string;
    view: 'line' | 'stack';
  } | null>(PREF_NW_VIEW_OVERRIDE_KEY, null);
  // Two conditions, not one: the reader has asked for the composition, and the answer on
  // screen has one to give. A stored preference outlives the data it was set on.
  const decomposable = !!stackCategories && stackCategories.length > 1;
  // Nothing is imposed on a curve that decomposes into fewer than two bands, whatever
  // the reader ticked: two categories of which one holds nothing is one band.
  const imposedBy =
    decomposable && selectedCategories && selectedCategories.length > 1
      ? [...selectedCategories].sort().join(',')
      : null;
  const overridden = imposedBy !== null && override?.selection === imposedBy ? override.view : null;
  const view = overridden ?? (imposedBy !== null ? 'stack' : chosen);
  const setView = (next: 'line' | 'stack') => {
    if (imposedBy !== null) setOverride({ selection: imposedBy, view: next });
    else setChosen(next);
  };
  const stacked = view === 'stack' && decomposable;
  // The dashed overlay is a second key on the same rows: `outageValue` carries a
  // figure only around the points that were taken on an incomplete valuation.
  const rows = useMemo(() => outageSplit(chartData, (p) => p.value), [chartData]);
  const modeLabelOf = (m: typeof mode) => (m === 'net' ? t('netWorth.net') : t('netWorth.gross'));
  // What the curve on screen did across a marker.
  const markerReading = (time: number) => {
    const jump = jumpAt(chartData, time, (r) => ({ value: r.value }));
    return jump && [{ label: modeLabelOf(mode), value: signedEurText(jump.value!) }];
  };
  // The axis frames the data instead of starting at zero, and an axis a few hundred euros
  // tall on a six-figure wealth would draw the same compact label twice. See `eurAxis`.
  const span = useMemo<[number, number]>(() => {
    const values = chartData.map((p) => p.value);
    return values.length ? [Math.min(...values), Math.max(...values)] : [0, 0];
  }, [chartData]);
  /* What the one curve is, in words. The same string the menu above the figure is showing,
     because the bubble over a date and the control that chose it name one quantity: a
     curve that does not move when the menu does is legible only while the two agree. */
  const modeLabel = modeLabelOf(mode);
  /* The menu's two entries. An entry this selection has nothing to say with keeps its
     place and gives the reason where its definition would go, because a list that is two
     entries long one minute and one the next says nothing about what happened to the
     other. */
  const readingOptions: SelectOption<Reading>[] = [
    {
      value: 'net',
      label: t('netWorth.net'),
      hint: readings.net ? t('netWorth.reading.net') : t('netWorth.reading.noDebt'),
      disabled: !readings.net,
    },
    {
      value: 'gross',
      label: t('netWorth.gross'),
      hint: readings.gross ? t('netWorth.reading.gross') : t('netWorth.reading.onlyDebt'),
      disabled: !readings.gross,
    },
  ];
  const marked = hasOutagePoint(chartData);
  // The real estate net of its loans, so the top of the stack is the net worth it is titled.
  const stackPoints = useMemo<StackPoint[]>(
    () =>
      chartData.map((p) => {
        const parts = { ...p.byCat };
        if (p.secured && parts.immobilier !== undefined) parts.immobilier -= p.secured;
        return { ...p, parts };
      }),
    [chartData],
  );
  const lastPoint = chartData[chartData.length - 1];
  const secured = chartData.some((p) => p.secured);
  /* Built here rather than inside the drawing, because the drawing answers at two levels
     a category's own curve divides into accounts, and a component that knew a category
     from an account would be two drawings sharing a file. */
  const stackBands = useMemo<StackBand[]>(
    () =>
      (stackCategories ?? []).map((key) => ({
        key,
        label:
          key === 'immobilier' && secured ? t('netWorth.stack.realEstateNet') : categoryLabel(key),
        color: CATEGORY_COLOR[key] ?? 'var(--c-other)',
      })),
    [stackCategories, secured, t],
  );
  const latestGross = useMemo(() => {
    const last = stackPoints[stackPoints.length - 1]?.parts ?? {};
    return Object.values(last).reduce((acc, v) => acc + v, 0);
  }, [stackPoints]);
  // Compact ticks: day + month on a short span, where the year is the same everywhere,
  // and month + year once the axis crosses more than a year, where two ticks a year apart
  // would otherwise read the same. Otherwise the preferred format, which carries its year.
  // The formatter is built once and not per tick: constructing an `Intl.DateTimeFormat`
  // costs about a millisecond, and a dozen of them per redraw was an eighth of the time a
  // resize of this card spent, measured while dragging the rule on the overview.
  const spansYears =
    chartData.length > 1 &&
    Date.parse(chartData[chartData.length - 1]!.date) - Date.parse(chartData[0]!.date) >
      400 * 86_400_000;
  const tickFormat = useMemo(
    () =>
      dateFmt === 'locale'
        ? dateFormatter(
            dateLocale(),
            spansYears
              ? { month: 'short', year: '2-digit', timeZone: 'UTC' }
              : { day: '2-digit', month: 'short', timeZone: 'UTC' },
          )
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `dateLocale()` reads the language preference, so `locale` stands for the call
    [dateFmt, locale, spansYears],
  );
  const formatTick = (v: number) =>
    tickFormat ? tickFormat.format(new Date(v)) : formatDate(v, dateFmt);

  // The new window's label is already up while these figures still belong to the old one.
  const staleClass = busy ? 'opacity-50' : '';

  return (
    <Card className={`animate-rise ${className ?? ''}`}>
      {/* On a phone the header comes apart: the figure goes straight under the title, and
          the controls follow it on one row, rather than two rows of them before the figure. */}
      <div className="flex flex-col" aria-busy={busy || undefined}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3 max-sm:contents">
          {/* The reading, as a menu that says what each of its entries means.
            Two labels alone could not: the wealth, the net and the gross are three words
            for one picture, and a reader told the curve was one of them had no way of
            knowing what the other would have been, nor what the one they were on had
            taken off. A definition under each name is what makes a single curve that does
            not move legible, which is the whole of why there is one curve again.

            Entries are refused rather than hidden, and the sentence under a refused name
            is the reason: see `readingsOf`. */}
          <Select
            value={mode}
            onChange={onModeChange}
            options={readingOptions}
            ariaLabel={t('netWorth.readingLabel')}
            buttonClassName="inline-flex items-center gap-1.5 font-display text-lg tracking-tight text-ink pointer-coarse:min-h-9"
          />
          {/* One wrapping row for every control of this header, the page's own included,
            rather than a row of its own per control. On a phone the window chips take
            the full width and push whatever follows onto another line, so a toggle in
            a box of its own would cost a third 36px row before the reader reaches the
            figure; sharing the row lets it sit beside the category filter instead. */}
          <div className="flex flex-wrap items-center gap-2 max-sm:order-last max-sm:mt-3">
            {/* Left of whatever the page adds, and left of the window chips, because
              this is the only control that changes what the drawing *is* rather than
              which stretch of it is on screen. Hidden outright when the curve cannot
              be taken apart: a control that would do nothing is worse than none. */}
            {decomposable && (
              <ViewToggle
                view={view}
                onChange={setView}
                options={curveViews(t('netWorth.view.line'), t('netWorth.view.stack'))}
              />
            )}
            {controls}
            {markers && <MarkersToggle m={markers} id="nw-markers" />}
          </div>
        </div>
        {markers && <MarkersFilter m={markers} id="nw-markers" />}

        {/* The figure, and right of its euro sign the second way to mask it (the first is
          in the user menu; both drive the one stored preference). The amount is stacked
          in a one-cell grid with an invisible copy of itself, so the cell is always as
          wide as the widest of the two states and the mask neither shrinks the figure
          nor drags the button leftwards under the reader's cursor. */}
        {/* One step down below `sm`. A six-figure amount already measured 330px against
          the 316px a 390px-wide phone leaves inside this card, so it spilled past the
          card's edge before anything was put beside it; at 2.25rem it fits with the
          button and room to spare. A larger amount steps down further (`fitFigure`), since
          an amount cut by an ellipsis is a wrong amount. */}
        <p
          className={`@container flex items-center gap-2 tnum font-display text-4xl tracking-tight transition-opacity max-sm:mt-2 sm:text-5xl ${staleClass}`}
        >
          <span
            className="grid whitespace-nowrap"
            style={fitFigure(formatEur(netWorthValue), '3rem')}
          >
            <span aria-hidden className="invisible col-start-1 row-start-1">
              {formatEur(netWorthValue)}
            </span>
            <span className="col-start-1 row-start-1">
              <Money>{formatEur(netWorthValue)}</Money>
            </span>
          </span>
          <PrivacyToggleButton />
        </p>
        <div className={`mt-2 flex items-center gap-2.5 text-sm transition-opacity ${staleClass}`}>
          <SignedEur value={changeAbs} className="font-medium" />
          <SignedPct value={changePct} />
          {changeFrom ? (
            <span className="text-ink-faint">
              {t('netWorth.variationSince', { date: formatDate(changeFrom) })}
            </span>
          ) : period.kind === 'window' && period.window === 'all' ? (
            <span className="text-ink-faint">{t('netWorth.variationSinceStart')}</span>
          ) : (
            // The pill says it to the eye; a screen reader still needs the words.
            <span className="sr-only">{t('netWorth.variationOverPeriod')}</span>
          )}
        </div>

        {/* Whole euros: the amount is named inside a sentence, where cents are noise. */}
        {changeContributions !== 0 && (
          <p className="mt-1.5 text-xs text-ink-soft">
            <MoneyText>
              {t(changeContributions > 0 ? 'netWorth.exDeposits' : 'netWorth.exWithdrawals', {
                amount: formatEur(Math.abs(changeContributions), { decimals: 0 }),
              })}
            </MoneyText>
          </p>
        )}
      </div>

      {/* Said only where a hand was overruled. The refused entry carries this very
          sentence in the menu, but a menu is shut until it is opened, and a reader who
          ticked two categories and found the heading changed word under them is owed the
          reason on the screen rather than behind a click. It goes as the filter goes. */}
      {readings.forced && (
        <p className="mt-2 text-xs text-ink-soft">
          {readings.net ? t('netWorth.reading.onlyDebt') : t('netWorth.reading.noDebt')}
        </p>
      )}

      {note}

      {stacked ? (
        /* A column, so a caller whose card is one too can hand `chartHeightClass` a chart
           that grows: the overview's row holds one height and the chart is what fills it.
           Inert where the card is not a flex column, which is every other caller. */
        <div className={`mt-4 flex flex-auto flex-col transition-opacity ${staleClass}`}>
          <NetWorthStack
            points={stackPoints}
            bands={stackBands}
            gradientId={`${gradientId}-stack`}
            chartHeightClass={chartHeightClass}
            formatTick={formatTick}
            name={t('netWorth.view.stack')}
            totalLabel={mode === 'net' ? t('netWorth.net') : t('netWorth.gross')}
            net={mode === 'net'}
            latestGross={latestGross}
            markers={markers}
            reading={markerReading}
          />
          {secured && lastPoint?.byCat?.immobilier !== undefined && (
            <p className="mt-2 measure-note text-xs text-ink-faint">
              <MoneyText>
                {t('netWorth.stack.realEstateNetNote', {
                  value: formatEur(lastPoint.byCat.immobilier, { decimals: 0 }),
                  debt: formatEur(lastPoint.secured ?? 0, { decimals: 0 }),
                })}
              </MoneyText>
            </p>
          )}
        </div>
      ) : (
        <div className={`flex flex-auto flex-col transition-opacity ${staleClass}`}>
          <ChartFrame
            className={`mt-4 ${chartHeightClass}`}
            name={t('netWorth.view.line')}
            data={seriesData(chartData, BY_DATE, [
              { name: modeLabel, value: (p) => p.value, format: wholeEur, relative: true },
            ])}
          >
            <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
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
                // The data's own range, never zero. recharts anchors a numeric axis at
                // zero by default, and a wealth that lives between 221 k and 242 k then
                // gets an axis from 0 to 260 k: measured on the demonstration account at
                // 390 px, the curve spent 17 px of a 256 px plot and read as a flat rule
                // under a card announcing +9,49 %. A block that contradicts its own
                // label teaches the reader to stop looking at it. This is the convention
                // `PerformanceRow` already applies to the same shape of curve one click
                // away, and the reason is the same one written there: the axis frames
                // what is drawn on it.
                //
                // `'auto'` on both sides and not the `span` above: the keyword is what
                // makes recharts widen the domain to its own round graduations, and a
                // pair of numbers here would pin the top and bottom labels to the raw
                // extremes of the data.
                //
                // The frame follows the one curve, and the reader is told which quantity
                // that is rather than shown it move: switching the menu above lowers
                // every point by the debts and the frame goes down with them, so the
                // curve comes back in much the same place. That is why the menu defines
                // its entries instead of leaving the drawing to say what changed.
                //
                // Only this view of the card. The stacked one beside it is parts of a
                // whole and its baseline is a real zero (`stackFloor`).
                domain={['auto', 'auto']}
              />
              <Tooltip
                isAnimationActive={false}
                cursor={LINE_CURSOR}
                content={<ChartTooltip />}
                labelFormatter={(label) => formatDate(Number(label))}
                // Named by the reading on screen rather than by the word "Patrimoine"
                // alone: the menu above is what decides which of the two quantities this
                // bubble is reporting, so the bubble says which one it got.
                formatter={eurTooltip(modeLabel)}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke="var(--brand)"
                strokeWidth={2}
                fill={`url(#${gradientId})`}
                // The band hangs under the curve, whatever sign the curve has. With the
                // domain above, recharts would fill from the top of the plot down on a
                // net worth that is negative all window long, the wash would then read
                // as the quantity when the quantity is the line. Same reasoning, same
                // spelling, as `PerformanceRow` on a category of debts.
                baseValue="dataMin"
                dot={showDots && rows.length < 3 ? { r: 3, fill: 'var(--brand)' } : false}
              />
              {/* Laid over the filled band rather than cutting it: an area cannot be
              split the way a line can, so the stretches that touch a point taken
              during an outage are redrawn dashed on top, with a hollow ring on the
              point itself. Shape and stroke, never a hue.

              `tooltipType` because this line is the chosen curve a second time, over the
              marked stretches only: named in the bubble it would print the hovered amount
              twice on the very points the bubble already has a sentence about. */}
              <Line
                type="monotone"
                dataKey="outageValue"
                tooltipType="none"
                stroke="var(--ink)"
                strokeWidth={2}
                strokeDasharray={outageDash}
                dot={<OutageDot stroke="var(--ink)" />}
                activeDot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
              {markers && <ChartMarkers m={markers} reading={markerReading} />}
            </AreaChart>
          </ChartFrame>
          {markers && <MarkerTrack m={markers} />}
          {/* Only when the curve carries a mark, and right under it, because that is what
          it explains. A legend for something nobody can see is noise. */}
          {marked && (
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ink-soft">
              <OutageLegendItem color="var(--ink)" />
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}

/** One drawing the group offers: what it stands for, what it is called, its glyph. */
export interface ToggleView<T extends string> {
  value: T;
  label: string;
  Icon: AppIcon;
}

/**
 * The two views of one curve, in the order the caller draws them.
 *
 * The words are the caller's, because the same pair of buttons offers two different
 * decompositions: the wealth divides into categories and a category into its accounts,
 * and a control labelled "composition par catégorie" on a category page would name the
 * level the reader has already left. The drawing, the accessible name and this label
 * therefore all come from one call site rather than from three.
 */
export function curveViews(lineLabel: string, stackLabel: string): ToggleView<'line' | 'stack'>[] {
  const line = { value: 'line' as const, label: lineLabel, Icon: IconLineChart };
  const stack = { value: 'stack' as const, label: stackLabel, Icon: IconChartArea };
  return [line, stack];
}

/**
 * One drawing out of several of the same figures: the wealth as a line against the stack
 * of asset categories that makes it up, or the three shapes the wealth screen offers.
 *
 * Pressed buttons rather than a switch, because no view is the "on" state of another:
 * they are the same figures, drawn to answer a different question. Which is also why the
 * entries come from a list rather than from a fixed pair, so a view added or withdrawn is
 * an entry and nothing else.
 *
 * 28px square under a pointer and 36px under a thumb, which is the allocation card's
 * view pair exactly, and puts this group at the 34px the window chips beside it have
 * always been. It asked for 44px at every width before, chips or not, which made it
 * the tallest thing in the header by 20px and set the height of the whole row: the
 * one control in it drawn for a thumb, on a row a mouse was reading.
 *
 * The frame itself goes under a coarse pointer. Its border and its `p-0.5` sit outside
 * the chips' floor and add six pixels to it, which is what left this group six taller
 * than the filter and the period select it shares a row with. Without them the three
 * are the one height, and the pressed chip still says which view is on.
 */
export function ViewToggle<T extends string>({
  view,
  onChange,
  options,
  label,
}: {
  view: T;
  onChange: (v: T) => void;
  options: ToggleView<T>[];
  /** What the group as a whole is asking; the curve's own question when unsaid. */
  label?: string;
}) {
  const { t } = useTranslation('wealth');
  return (
    <div
      className="flex gap-1 rounded-[var(--radius-sm)] field-border control-fill border bg-surface p-0.5 pointer-coarse:border-0 pointer-coarse:bg-transparent pointer-coarse:bg-none pointer-coarse:p-0"
      role="group"
      aria-label={label ?? t('netWorth.view.label')}
    >
      {options.map((option) => (
        <Chip
          key={option.value}
          icon
          active={view === option.value}
          onClick={() => onChange(option.value)}
          aria-pressed={view === option.value}
          aria-label={option.label}
          title={option.label}
        >
          <option.Icon aria-hidden width={16} height={16} />
        </Chip>
      ))}
    </div>
  );
}
