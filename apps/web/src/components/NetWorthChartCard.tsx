import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, AreaChart, Line, Tooltip, XAxis, YAxis } from 'recharts';
import type { TimeWindow } from '@badlen/shared';
import { Card, Chip, Select } from './ui';
import { OutageDot, OutageLegendItem, hasOutagePoint, outageDash, outageSplit } from './OutageMark';
import { IconChartArea, IconLineChart } from './icons';
import { PrivacyToggleButton } from './PrivacyToggle';
import { NetWorthStack, type StackBand, type StackPoint } from './NetWorthStack';
import { CATEGORY_COLOR, categoryLabel } from '../lib/assetClasses';
import { AXIS, eurAxis, LINE_CURSOR } from '../lib/chart';
import { chartNumber, formatEur } from '../lib/format';
import { SignedEur, SignedPct } from './SignedFigure';
import { Money, MoneyText, usePrivacyFormat } from '../lib/privacy';
import { dateLocale, readDateFormat, formatDate } from '../lib/preferences';
import { usePersistentState } from '../lib/usePersistentState';
import { ChartFrame } from './ChartFrame';
import { ChartTooltip } from './ChartTooltip';

/** Which of the two readings of the curve the reader last chose, kept where the window
 * preference is kept: the selector beside it survives a reload too. */
export const PREF_NW_VIEW_KEY = 'badlen:pref:netWorthView';

/**
 * The reading the reader asked for *against* an imposition, and the selection it was asked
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
  netWorthValue,
  changeAbs,
  changePct,
  changeContributions = 0,
  changeFrom = null,
  window,
  chartData,
  stackCategories,
  selectedCategories = null,
  gradientId,
  chartHeightClass,
  showDots = false,
  controls,
  note,
  className,
}: {
  mode: 'net' | 'gross';
  onModeChange: (m: 'net' | 'gross') => void;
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
  window: TimeWindow;
  /**
   * `incomplete` says the point was taken while at least one line had no price, so its
   * figure is understated for good. The curve draws such a point apart instead of
   * letting the dip it leaves read as a fall that happened.
   *
   * `altValue` is the same day read the other way round: the gross worth on a card set to
   * net, the net worth on a card set to gross. The drawing needs it because the two
   * readings are compared by switching between them, and a curve framed on its own values
   * alone comes back in the same place with the same shape under either of them (see the
   * axis below). Absent where the caller has only one reading to give.
   */
  chartData: {
    date: string;
    value: number;
    altValue?: number;
    incomplete: boolean;
    byCat?: Record<string, number>;
  }[];
  /**
   * The asset categories the drawn points can be taken apart into, in the order the API
   * lists them. Null or shorter than two means there is nothing to decompose, and the
   * second reading is not offered rather than offered and empty.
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
  // The composition until the reader says otherwise, the wealth taken apart being what
  // this card is read for. The key is unchanged, so a reader who had already chosen the
  // line keeps it.
  const [chosen, setChosen] = usePersistentState<'line' | 'stack'>(PREF_NW_VIEW_KEY, 'stack');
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
  /* Whether the reading the reader did not choose is a different curve at all.
     Half a euro, because the two readings of a portfolio carrying no debt are the same
     figure to the cent, and a rounding apart would lay a second curve exactly over the
     first under a legend row naming a gap nobody can see. */
  const altDrawn = useMemo(
    () => chartData.some((p) => p.altValue !== undefined && Math.abs(p.altValue - p.value) >= 0.5),
    [chartData],
  );
  /* The stretch of euros the drawing uses: both readings, and never only the drawn one.
     An axis taken from the drawn values alone follows them. Switching from gross to net
     lowers every point by roughly the same proportion, so the curve came back at the same
     place with the same shape and only the graduations moved, which is nowhere a reader is
     looking; on a portfolio carrying two loans the dropdown read as broken. Framed on the
     two readings together, the switch moves the curve by the debts.

     Still not anchored at zero: an axis a few hundred euros tall on a six-figure wealth
     would draw the same compact label twice, and widening the frame to hold both readings
     can only make that resolution easier, never harder. See `eurAxis`. */
  const span = useMemo<[number, number]>(() => {
    const values = chartData.flatMap((p) =>
      altDrawn && p.altValue !== undefined ? [p.value, p.altValue] : [p.value],
    );
    return values.length ? [Math.min(...values), Math.max(...values)] : [0, 0];
  }, [chartData, altDrawn]);
  /* What each of the two curves is, in words: the tooltip names both and the legend names
     the faint one, in the very words the selector above the figure is written with. */
  const modeLabel = mode === 'net' ? t('netWorth.net') : t('netWorth.gross');
  const altLabel = mode === 'net' ? t('netWorth.gross') : t('netWorth.net');
  const marked = hasOutagePoint(chartData);
  const stackPoints = useMemo<StackPoint[]>(
    () => chartData.map((p) => ({ ...p, parts: p.byCat ?? {} })),
    [chartData],
  );
  /* Built here rather than inside the drawing, because the drawing answers at two levels
     a category's own curve divides into accounts, and a component that knew a category
     from an account would be two drawings sharing a file. */
  const stackBands = useMemo<StackBand[]>(
    () =>
      (stackCategories ?? []).map((key) => ({
        key,
        label: categoryLabel(key),
        color: CATEGORY_COLOR[key] ?? 'var(--c-other)',
      })),
    [stackCategories],
  );
  const latestGross = useMemo(() => {
    const last = chartData[chartData.length - 1]?.byCat ?? {};
    return Object.values(last).reduce((acc, v) => acc + v, 0);
  }, [chartData]);
  // Compact ticks: day + month for the local format, otherwise the preferred format.
  const formatTick = (v: string) =>
    dateFmt === 'locale'
      ? new Intl.DateTimeFormat(dateLocale(), { day: '2-digit', month: 'short' }).format(
          new Date(v),
        )
      : formatDate(v, dateFmt);

  return (
    <Card className={`animate-rise ${className ?? ''}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <Select
          value={mode}
          onChange={onModeChange}
          options={[
            { value: 'net', label: t('netWorth.net') },
            { value: 'gross', label: t('netWorth.gross') },
          ]}
          buttonClassName="inline-flex items-center gap-1.5 font-display text-lg tracking-tight text-ink pointer-coarse:min-h-11"
        />
        {/* One wrapping row for every control of this header, the page's own included,
            rather than a row of its own per control. On a phone the window chips take
            the full width and push whatever follows onto another line, so a toggle in
            a box of its own would cost a third 44px row before the reader reaches the
            figure; sharing the row lets it sit beside the category filter instead. */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Left of whatever the page adds, and left of the window chips, because
              this is the only control that changes what the drawing *is* rather than
              which stretch of it is on screen. Hidden outright when the curve cannot
              be taken apart: a control that would do nothing is worse than none. */}
          {decomposable && <ViewToggle view={view} onChange={setView} stackFirst />}
          {controls}
        </div>
      </div>

      {/* The figure, and right of its euro sign the second way to mask it (the first is
          in the user menu; both drive the one stored preference). The amount is stacked
          in a one-cell grid with an invisible copy of itself, so the cell is always as
          wide as the widest of the two states and the mask neither shrinks the figure
          nor drags the button leftwards under the reader's cursor. */}
      {/* One step down below `sm`. A six-figure amount already measured 330px against
          the 316px a 390px-wide phone leaves inside this card, so it spilled past the
          card's edge before anything was put beside it; at 2.25rem it fits with the
          button and room to spare. `truncate` is the backstop for the amount that
          outgrows even that, so a very large number clips instead of escaping. */}
      <p className="flex items-center gap-2 tnum font-display text-4xl tracking-tight sm:text-5xl">
        <span className="grid min-w-0">
          <span aria-hidden className="invisible col-start-1 row-start-1 truncate">
            {formatEur(netWorthValue)}
          </span>
          <span className="col-start-1 row-start-1 truncate">
            <Money>{formatEur(netWorthValue)}</Money>
          </span>
        </span>
        <PrivacyToggleButton />
      </p>
      <div className="mt-2 flex items-center gap-2.5 text-sm">
        <SignedEur value={changeAbs} className="font-medium" />
        <SignedPct value={changePct} />
        <span className="text-ink-faint">
          {changeFrom
            ? t('netWorth.variationSince', { date: formatDate(changeFrom) })
            : window === 'all'
              ? t('netWorth.variationSinceStart')
              : t('netWorth.variationOverPeriod')}
        </span>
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

      {note}

      {stacked ? (
        <div className="mt-4">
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
          />
        </div>
      ) : (
        <>
          <ChartFrame className={`mt-4 ${chartHeightClass}`} name={t('netWorth.view.line')}>
            <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="date" {...AXIS} minTickGap={40} tickFormatter={formatTick} />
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
                // `'auto'` on both sides and not the `span` above, although the two now
                // cover the same euros: the keyword is what makes recharts widen the
                // domain to its own round graduations, and a pair of numbers here would
                // pin the top and bottom labels to the raw extremes of the data. What
                // keeps the frame identical under either reading is that both curves are
                // handed to the chart, so recharts' own range already spans the two.
                //
                // Only this reading of the card. The stacked one beside it is parts of a
                // whole and its baseline is a real zero, so it keeps recharts' default.
                domain={['auto', 'auto']}
              />
              <Tooltip
                isAnimationActive={false}
                cursor={LINE_CURSOR}
                content={<ChartTooltip />}
                labelFormatter={(label) => formatDate(String(label))}
                // Each row named after its own curve, which is what tells the two
                // readings apart at a date: a single shared label was enough while the
                // bubble could only ever hold one amount.
                formatter={(v: unknown, name: unknown) => [formatEur(chartNumber(v)), String(name)]}
              />
              <Area
                type="monotone"
                dataKey="value"
                name={modeLabel}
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
              {/* The reading the reader did not choose, laid faint over the band so the
              gap between the two is on screen rather than only in the header: that gap is
              the debts, which is the same drawing the stacked view beside it makes of the
              same pair. It is what makes the selector above visibly do something, the
              bold curve changing track under it; the axis already frames both, so the
              move is honest rather than a redrawing at a new scale.

              Off the chart entirely where the two readings coincide: a portfolio with no
              debt would otherwise carry a second curve exactly under the first. */}
              {altDrawn && (
                <Line
                  type="monotone"
                  dataKey="altValue"
                  name={altLabel}
                  stroke="var(--ink-faint)"
                  strokeWidth={1.5}
                  dot={false}
                  activeDot={false}
                  isAnimationActive={false}
                />
              )}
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
            </AreaChart>
          </ChartFrame>
          {/* Only what is on the drawing, and right under it, because that is what it
          explains. A legend for something nobody can see is noise. */}
          {(altDrawn || marked) && (
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ink-soft">
              {altDrawn && (
                <li className="flex items-center gap-2">
                  {/* The very stroke used on the curve rather than a colour chip, which is
                      the rule the outage mark beside it is drawn by: the reader compares a
                      picture to a picture. */}
                  <svg
                    aria-hidden="true"
                    width="26"
                    height="10"
                    viewBox="0 0 26 10"
                    className="shrink-0 overflow-visible"
                  >
                    <line
                      x1="0"
                      y1="5"
                      x2="26"
                      y2="5"
                      stroke="var(--ink-faint)"
                      strokeWidth="1.5"
                    />
                  </svg>
                  <span>{t('netWorth.otherReading', { label: altLabel })}</span>
                </li>
              )}
              {marked && <OutageLegendItem color="var(--ink)" />}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}

/**
 * The two readings of one curve: the wealth as a line, and the wealth as the stack
 * of asset categories that makes it up.
 *
 * A pair of pressed buttons rather than a switch, because neither reading is the
 * "on" state of the other: both are the same figure, drawn to answer a different
 * question.
 *
 * 28px square under a pointer and 44px under a thumb, which is the allocation card's
 * view pair exactly, and puts this group at the 34px the window chips beside it have
 * always been. It asked for 44px at every width before, chips or not, which made it
 * the tallest thing in the header by 20px and set the height of the whole row: the
 * one control in it drawn for a thumb, on a row a mouse was reading.
 */
export function ViewToggle({
  view,
  onChange,
  lineLabel,
  stackLabel,
  stackFirst = false,
}: {
  view: 'line' | 'stack';
  onChange: (v: 'line' | 'stack') => void;
  /* The words are the caller's, because the same pair of buttons offers two different
     decompositions: the wealth divides into categories and a category into its accounts,
     and a control labelled "composition par catégorie" on a category page would name the
     level the reader has already left. The drawing, the accessible name and this label
     therefore all come from one call site rather than from three. */
  lineLabel?: string;
  stackLabel?: string;
  /* The default reading goes first. The wealth card opens on the composition, so its first
     button is the one already pressed; a category page opens on the line and keeps it
     first. */
  stackFirst?: boolean;
}) {
  const { t } = useTranslation('wealth');
  const line = {
    value: 'line' as const,
    label: lineLabel ?? t('netWorth.view.line'),
    Icon: IconLineChart,
  };
  const stack = {
    value: 'stack' as const,
    label: stackLabel ?? t('netWorth.view.stack'),
    Icon: IconChartArea,
  };
  const options = stackFirst ? [stack, line] : [line, stack];
  return (
    <div
      className="flex gap-1 rounded-[var(--radius-sm)] border border-line bg-surface p-0.5"
      role="group"
      aria-label={t('netWorth.view.label')}
    >
      {options.map(({ value, label, Icon }) => (
        <Chip
          key={value}
          icon
          active={view === value}
          onClick={() => onChange(value)}
          aria-pressed={view === value}
          aria-label={label}
          title={label}
        >
          <Icon aria-hidden width={16} height={16} />
        </Chip>
      ))}
    </div>
  );
}
