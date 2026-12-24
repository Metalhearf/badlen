import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, ComposedChart, Line, Tooltip, XAxis, YAxis } from 'recharts';
import { OutageDot, hasOutagePoint, outageDash, outageSplit } from './OutageMark';
import { TooltipShell } from './analytics/chartKit';
import { formatEur, formatPercent } from '../lib/format';
import { Money, usePrivacyFormat } from '../lib/privacy';
import { formatDate } from '../lib/preferences';
import { ChartMarkers, MarkerTrack, type Markers } from './timeline/ChartMarkers';
import { AXIS, eurAxis, LINE_CURSOR, TIME_AXIS } from '../lib/chart';
import { useActiveSegment } from '../lib/useActiveSegment';
import { ChartFrame } from './ChartFrame';
import { BY_DATE, seriesData, wholeEur } from '../lib/chartData';
import { Chip } from './ui';

/**
 * One curve taken apart: one band per part, stacked to the whole, in euros.
 *
 * Two callers ask it two questions of two different grains, the wealth curve divides into
 * asset categories, a category's own curve into the accounts filed under it. Both stay in
 * euros: a share says property is three quarters of what the reader owns, and only an
 * amount says whether that quarter grew because the rest fell.
 *
 * What a band *is* therefore belongs to the caller and is handed in as `bands`. Nothing
 * here knows a category from an account, which is what lets one drawing answer at both
 * levels rather than two drawings drifting apart.
 *
 * A debt is not a band: the bands are what is owned, so their top is the gross total, and
 * on the net side the total line runs below the stack by exactly the outstanding debts.
 * The tooltip names that gap in words rather than leaving it to be measured by eye. A
 * caller may hand in a band already net of its own debts (real estate less the loans linked
 * to it); the gap is then only what no band carries.
 */

/** A drawn point, with what it was made of when the API could say. */
export interface StackPoint {
  date: string;
  value: number;
  incomplete: boolean;
  /** What each band was worth that day, in euros. A key absent held nothing. */
  parts: Record<string, number>;
}

/**
 * One band, as the caller declares it.
 *
 * `staleFrom` exists because a stacked band is read far more literally than a total is: a
 * flat stretch on a total is one the eye cannot impute to anything, while the same stretch
 * inside a named band is a claim about that account. So a band resting on a figure nothing
 * will update again says from which day, and the drawing marks that stretch.
 */
export interface StackBand {
  key: string;
  /** The words the legend and the tooltip print. Already in the reader's language. */
  label: string;
  /** A hue from the product's palette. Never one written at a call site. */
  color: string;
  /** True for a closed account, badged in the legend: its band is still drawn. */
  archived?: boolean;
  /**
   * The first drawn day from which this band rests on a figure nothing will ever update
   * again, or null/absent when it rests on a measurement throughout.
   */
  staleFrom?: string | null;
}

/**
 * The order the bands are laid out in, heaviest at the bottom: sorted by what each band is
 * worth at the last drawn point, so the base is the steadiest part of the stack and the
 * thin bands are not squeezed between two masses. Ties keep the order they arrived in, so
 * two equal bands never swap places between renders.
 *
 * Which bands there *are* is not decided here: the caller has already folded whatever did
 * not fit (see `MAX_STACK_BANDS`), a choice that needs the figures of every day.
 */
function stackOrder(bands: StackBand[], points: StackPoint[]): StackBand[] {
  const last = points[points.length - 1]?.parts ?? {};
  return [...bands].sort((a, b) => (last[b.key] ?? 0) - (last[a.key] ?? 0));
}

/**
 * The stretch of euros the drawing actually uses: from the lowest line on it to the highest.
 *
 * The lines are every band's top edge and the total drawn over them. The zero every stack
 * rests on is deliberately not one of them. recharts counts it, so the axis ran from 0 and
 * a wealth that moved from 221 k to 242 k over a year was drawn as a flat roof on a 400 k
 * column, the reader could not see the +9,49 % printed above it. Framing on the lines
 * gives the movements the height, and costs the bottom band its honesty: its thickness no
 * longer says what it is worth, only how it moved. The legend under the drawing still
 * prints its amount, which is where that figure is read.
 *
 * Every edge and the total, never "the bottom band's top": on a net curve whose debts
 * outweigh what is owned the total runs below every band, possibly below zero, and the
 * frame has to reach it. A window where nothing moved returns a zero-height stretch, which
 * the axis widens around the value rather than collapsing (see the `domain` below).
 *
 * `total` is false where the total line is not on the drawing, which is what the legend's
 * filter does: framing on a curve that is not there squashed two bands worth 19 k under a
 * 242 k ceiling, and the reader who asked to see those two bands got a flat line.
 */
export function stackSpan(
  points: StackPoint[],
  order: StackBand[],
  total = true,
): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const point of points) {
    let edge = 0;
    if (total) {
      lo = Math.min(lo, point.value);
      hi = Math.max(hi, point.value);
    }
    for (const band of order) {
      edge += point.parts[band.key] ?? 0;
      lo = Math.min(lo, edge);
      hi = Math.max(hi, edge);
    }
  }
  return points.length ? [lo, hi] : [0, 0];
}

export function NetWorthStack({
  points,
  bands,
  gradientId,
  chartHeightClass,
  formatTick,
  /** What this stack is, in words: the accessible name of the drawing. */
  name,
  /** What the total line is, in words, for the head of the tooltip. */
  totalLabel,
  /** True when the curve above is the net worth, so the gap to the stack is the debts. */
  net,
  /** Gross total at the last drawn point: what the legend takes its shares of. */
  latestGross,
  markers,
  reading,
}: {
  markers?: Markers;
  reading?: (time: number) => string | null;
  points: StackPoint[];
  bands: StackBand[];
  gradientId: string;
  chartHeightClass: string;
  formatTick: (v: number) => string;
  name: string;
  totalLabel: string;
  net: boolean;
  latestGross: number;
}) {
  const pf = usePrivacyFormat();
  const order = useMemo(() => stackOrder(bands, points), [bands, points]);
  /**
   * The band the pointer is resting on in the legend, dimmed away from everywhere else:
   * most bands can be a couple of pixels thick on a real portfolio.
   *
   * Decoration and nothing else, on purpose, so a thumb with no hover and a reader on the
   * keyboard lose nothing: every amount it could show is already printed on the very row
   * that triggers it.
   *
   * The rule itself is the allocation ring's, taken whole: which key is lit, how far the
   * rest steps back, and the pair of handlers that light it. This stack and that ring are
   * read on one screen, so a hover that answers differently on one of them reads as two
   * drawings rather than two readings of the same wealth. What stays local is the ribbons'
   * own pair of opacities below: a band is a gradient under a stroke and not a filled arc,
   * and the shared 0,3 on a fill already near a tenth is a band that never stepped back.
   */
  const { active: focus, dim, highlight } = useActiveSegment();
  /**
   * The bands the reader asked to see alone, by pressing them in the legend. The empty set
   * is every band, which is the dashboard category filter's own reading of "nothing ticked"
   * and what makes the last press the way back out: pressing the only chosen band again
   * empties the set and everything returns.
   *
   * Not stored anywhere. This is a reading of one drawing for one minute, and a stack that
   * comes back from a reload with five of its bands gone is a chart the reader has to
   * repair before they can read it.
   */
  const [picked, setPicked] = useState<string[]>([]);
  // A band that has left the answer since it was pressed must not go on filtering by a key
  // no point carries any more.
  const chosen = useMemo(
    () => picked.filter((key) => order.some((band) => band.key === key)),
    [picked, order],
  );
  const drawn = useMemo(
    () => (chosen.length > 0 ? order.filter((band) => chosen.includes(band.key)) : order),
    [chosen, order],
  );
  const toggle = (key: string) =>
    setPicked(chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key]);
  // The total line is split the same way the plain curve is, so the outage mark means the
  // same thing on both views. The rows carry one more key per band that has something to
  // confess: a stacked `Area` cannot be dashed over part of itself, so the marked stretch
  // is redrawn as a line on top of it.
  const rows = useMemo(() => {
    const stale = drawn.filter((b) => b.staleFrom);
    return outageSplit(points, (p) => p.value).map((row) => {
      if (stale.length === 0) return row;
      const tops: Record<string, number | null> = {};
      let cumulative = 0;
      for (const band of drawn) {
        cumulative += row.parts[band.key] ?? 0;
        if (band.staleFrom) {
          tops[staleKey(band.key)] = row.date >= band.staleFrom ? cumulative : null;
        }
      }
      return { ...row, ...tops };
    });
  }, [points, drawn]);
  const filtered = chosen.length > 0;
  // The outage mark is drawn on the total line, so it has nothing to explain while that
  // line is off the drawing.
  const marked = hasOutagePoint(points) && !filtered;
  // A net line that rides the stack top all along says nothing the top edge does not: it is
  // drawn only where a debt no band carries keeps it under the stack, or to carry an outage.
  const lined = useMemo(() => {
    if (filtered) return false;
    if (!net || hasOutagePoint(points)) return true;
    return points.some((p) => {
      const top = order.reduce((acc, band) => acc + (p.parts[band.key] ?? 0), 0);
      return Math.abs(top - p.value) >= 0.5;
    });
  }, [filtered, net, points, order]);
  const span = useMemo(() => stackSpan(points, drawn, lined), [points, drawn, lined]);

  return (
    <>
      <ChartFrame
        className={chartHeightClass}
        name={name}
        data={seriesData(points, BY_DATE, [
          { name: totalLabel, value: (p) => p.value, format: wholeEur, relative: true },
          ...drawn.map((band) => ({
            name: band.label,
            value: (p: StackPoint) => p.parts[band.key] ?? 0,
            format: wholeEur,
            relative: true,
          })),
        ])}
      >
        <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <defs>
            {/* One gradient per band rather than one flat fill: the gradient box is the
                band, not the chart, so each ribbon is lit along the line that bounds it and
                the boundary between two neighbours reads as an edge instead of a change of
                tint.

                The stops are low because in a stack every boundary already *is* a band's
                own stroke, and a fill dense enough to be a surface drowns the frontiers
                rather than drawing them. The middle stop is what makes it a glow under the
                line rather than a wash: a straight ramp still sits near a sixth of the hue
                halfway down, which on a band that is most of the drawing is a filled
                surface hundreds of pixels tall. */}
            {drawn.map((band) => (
              <linearGradient
                key={band.key}
                id={`${gradientId}-${band.key}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor={band.color} stopOpacity={0.32} />
                <stop offset="30%" stopColor={band.color} stopOpacity={0.1} />
                <stop offset="100%" stopColor={band.color} stopOpacity={0.015} />
              </linearGradient>
            ))}
          </defs>
          <XAxis {...TIME_AXIS} {...AXIS} minTickGap={40} tickFormatter={formatTick} />
          <YAxis
            {...eurAxis(pf, 48, span)}
            // The floor is the lowest line drawn (`stackSpan`), the ceiling recharts' own
            // top of the stack. `'auto'` on one side is what keeps the rounded graduations
            // of the plain curve: recharts widens the domain to its nice ticks, so the
            // floor lands on a round figure a little under the data, and a flat window
            // gets ticks around its value instead of an axis of no height.
            //
            // `allowDataOverflow` or none of it happens: without it recharts stretches any
            // domain back over every value it stacked, the zero under the bottom band
            // included. With it, the part of the bottom band under the floor is clipped.
            domain={[span[0], 'auto']}
            allowDataOverflow
          />
          <Tooltip
            isAnimationActive={false}
            cursor={LINE_CURSOR}
            content={<StackTooltip order={order} drawn={drawn} net={net} totalLabel={totalLabel} />}
          />
          {drawn.map((band) => (
            <Area
              key={band.key}
              type="monotone"
              dataKey={(row: StackPoint) => row.parts[band.key] ?? 0}
              name={band.key}
              stackId="nw"
              stroke={band.color}
              strokeWidth={1.5}
              fill={`url(#${gradientId}-${band.key})`}
              fillOpacity={focus && focus !== band.key ? 0.18 : 1}
              strokeOpacity={focus && focus !== band.key ? 0.3 : 1}
              className="[transition:fill-opacity_180ms,stroke-opacity_180ms] motion-reduce:transition-none"
              isAnimationActive={false}
            />
          ))}
          {/* The stretch of a band that rests on a figure nothing will update again,
              redrawn dashed along that band's own top edge and in that band's own hue.
              The dash is the cue and the colour only says which band it belongs to, which
              is the rule the outage mark is built on: a cue carried by colour alone is no
              cue for a reader who cannot separate two colours, and here there would be no
              second colour to separate anyway. The sentence under the legend names the
              band in words, for the reader who cannot see the drawing at all. */}
          {drawn
            .filter((band) => band.staleFrom)
            .map((band) => (
              <Line
                key={`stale-${band.key}`}
                type="monotone"
                dataKey={staleKey(band.key)}
                stroke={band.color}
                strokeWidth={2}
                strokeDasharray={outageDash}
                dot={false}
                activeDot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
          {/* The curve the header is set to, over the bands it is made of. On the
              gross side it rides the top of the stack and says so; on the net side
              it runs below it, and the distance between the two is the debts.

              Off the drawing while the legend filters it, because the axis then frames the
              chosen bands and a curve an order of magnitude above them would take the whole
              height back. The figure it stands for is the one in the card's header, the
              legend keeps naming it, and the sentence under the bands says so. */}
          {lined && (
            <>
              <Line
                type="monotone"
                dataKey="solidValue"
                stroke="var(--ink)"
                strokeWidth={1.5}
                dot={false}
                connectNulls={false}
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
            </>
          )}
          {markers && <ChartMarkers m={markers} reading={reading} />}
        </ComposedChart>
      </ChartFrame>
      {markers && <MarkerTrack m={markers} />}
      <StackLegend
        order={order}
        drawn={drawn}
        chosen={chosen}
        points={points}
        latestGross={latestGross}
        totalLabel={totalLabel}
        lined={lined}
        marked={marked}
        active={focus}
        dim={dim}
        highlight={highlight}
        onToggle={toggle}
        onShowAll={() => setPicked([])}
      />
    </>
  );
}

/**
 * The row key carrying one band's own top edge on the days its figure is a memory.
 *
 * Prefixed, so it can never collide with a band key: an account id is a cuid or a ULID
 * and a category is one word, and neither starts with this.
 */
function staleKey(key: string): string {
  return `stale:${key}`;
}

/**
 * What each band is worth, and what share of the whole it is, at the latest drawn
 * point.
 *
 * This is the legend and it is also the phone's tooltip. A thumb has no hover, and a
 * stack whose bands can only be read by pointing at them is a picture on a phone; so
 * the figures the pointer would reveal at any date are printed here for the one date
 * that needs no choosing, the most recent.
 *
 * Every band handed in is listed, named and drawn, at every width: what changes with the
 * width is only how many of them fit on a line. That is not the same promise as "nothing
 * is ever folded", which this component made until the accounts of one category became
 * bands too, eight categories is all the wealth can ever have, and a reader can hold
 * thirty accounts in one of them, past the ten hues the palette holds. Folding is
 * therefore a real thing that happens, and it happens *before* this drawing, where the
 * figures of every day are known: the caller hands in one band standing for the rest,
 * already named and already summed (`AccountPerformanceService.compositionOf`). Which is
 * what keeps the old promise's substance, the legend, the chart and the tooltip draw one
 * and the same list, so no one of them can contradict another.
 *
 * It is also the way into the drawing: pressing a row draws that band alone, pressing a
 * second adds it, and pressing the last chosen one gives every band back. Which is why the
 * amounts stay printed on a row whose band is hidden: the press filters the picture, it
 * does not take the figures away from the thumb that has no other way of reading them.
 */
function StackLegend({
  order,
  drawn,
  chosen,
  points,
  latestGross,
  totalLabel,
  lined,
  marked,
  active,
  dim,
  highlight,
  onToggle,
  onShowAll,
}: {
  order: StackBand[];
  /** The bands on the drawing right now: `order` itself while nothing is chosen. */
  drawn: StackBand[];
  /** The keys the reader pressed, empty while the whole stack is on screen. */
  chosen: string[];
  points: StackPoint[];
  latestGross: number;
  totalLabel: string;
  /** Whether the total line is on the drawing, which is what its row names. */
  lined: boolean;
  marked: boolean;
  /** The band the pointer is resting on, or null. The allocation ring's own rule. */
  active: string | null;
  dim: (key: string) => number;
  highlight: (key: string) => { onMouseEnter: () => void; onMouseLeave: () => void };
  onToggle: (key: string) => void;
  onShowAll: () => void;
}) {
  const { t } = useTranslation('wealth');
  const latest = points[points.length - 1];
  const last = latest?.parts ?? {};
  // Only the bands on screen have something to confess about a stretch nobody can see.
  const stale = drawn.filter((band) => band.staleFrom);
  const filtered = chosen.length > 0;
  return (
    <>
      {/* auto-fit over the card's own width, not a viewport breakpoint: this card is
          the whole page on a phone and seven tenths of it beside the allocation ring,
          so the same viewport gives the legend two very different widths. */}
      {/* 16rem is what the longest of these rows measures on one line with its label
          written out in full ("Comptes courants", a share and an amount): a card 990px
          wide fits three such columns, one 745px wide two. `min()` is what stops a phone
          falling back to one, which measured 320px of legend under a 288px chart — taller
          than the drawing it explains. Under two 16rem columns the track is half the card
          and the rows fold instead. */}
      <ul className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(16rem,calc(50%_-_0.5rem)),1fr))] gap-x-4 gap-y-1.5 text-sm">
        {order.map((band) => {
          const value = last[band.key] ?? 0;
          const on = !filtered || chosen.includes(band.key);
          return (
            <li key={band.key} className="flex items-center">
              <button
                type="button"
                onClick={() => onToggle(band.key)}
                {...highlight(band.key)}
                aria-pressed={chosen.includes(band.key)}
                // Lit and stepped back exactly as the allocation ring's legend is, which
                // is what the pointer was already doing to the band on the chart and to
                // nothing here: the row that caused the highlight was the one part of the
                // card that did not show it. The row keeps its resting position, the
                // padding the background needs given back as negative margin, so a card
                // nobody is pointing at looks exactly as it did; four pixels each side
                // against a 16px column gap, so two columns never bleed into one another.
                className={`-mx-1 flex min-w-0 flex-1 items-center gap-2 rounded px-1 text-left transition-colors pointer-coarse:min-h-9 ${
                  active === band.key ? 'bg-surface-2' : ''
                }`}
                style={{ opacity: dim(band.key) }}
              >
                {/* Filled while the band is on the drawing, a ring of its own hue once it
                    is off: a hue at rest and a hue put out read the same at 10px, and the
                    ring is the shape that says which of the two this is. An inset shadow
                    and not a border, which the unlayered rules of index.css beat. */}
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={
                    on
                      ? { background: band.color }
                      : { boxShadow: `inset 0 0 0 1.5px ${band.color}` }
                  }
                />
                {/* `flex-auto` on the name and nothing after it allowed to shrink, so the
                    fold happens exactly when the column cannot hold both and never sooner.
                    It costs four pixels: two lines are 40px against the 36px owed a thumb. */}
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
                  <span
                    className={`min-w-0 flex-auto truncate ${on ? 'text-ink-soft' : 'text-ink-faint'}`}
                  >
                    {band.label}
                  </span>
                  {/* A closed account still has a band, because the total above still counts
                      it. Saying so here is what stops the reader wondering why an account
                      they shut is in their composition. */}
                  {band.archived && (
                    <span className="shrink-0 rounded-full bg-surface-2 px-1.5 text-[0.65rem] text-ink-faint">
                      {t('netWorth.stack.archived')}
                    </span>
                  )}
                  {/* Printed whether the band is drawn or not: this row is the only tooltip a
                      thumb has, and hiding a band must not hide what it is worth. One box,
                      so a fold never leaves the share on a line without its amount. */}
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="tnum text-xs text-ink-faint">
                      {latestGross > 0 ? formatPercent((value / latestGross) * 100, 1) : '—'}
                    </span>
                    <span className={`tnum ${on ? 'text-ink' : 'text-ink-faint'}`}>
                      <Money>{formatEur(value, { decimals: 0 })}</Money>
                    </span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
        {/* The curve drawn over the bands, named by the words the header names it with.
            On the gross side it rides the top of the stack and passes for its outline;
            on the net side it runs below it, and a line the legend never mentions is a
            series the reader cannot account for. The mark is a stroke and not a dot,
            because the thing drawn is a line and not a surface. No share: it is not a
            part of the whole the shares are taken of. */}
        {/* The stroke is the mark of a line that is drawn, so the entry goes when the
            filter takes that line off the chart. The figure itself does not go anywhere:
            it is the amount in the card's header, right above.

            It does not step back under a hover either, where the bands' rows do: the
            total is not one of them, exactly as the allocation legend leaves its red
            balances at full strength under the shares of the ring. The line it names
            keeps its full strength on the drawing too, so the two agree. */}
        {latest && lined && (
          <li className="flex items-center gap-2">
            <span
              className="h-0.5 w-2.5 shrink-0 rounded-full"
              style={{ background: 'var(--ink)' }}
            />
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
              <span className="min-w-0 flex-auto truncate text-ink-soft">{totalLabel}</span>
              <span className="tnum shrink-0 text-ink">
                <Money>{formatEur(latest.value, { decimals: 0 })}</Money>
              </span>
            </span>
          </li>
        )}
      </ul>
      {/* What the filter does to the figures, said rather than left to be worked out: the
          curve and the total are the whole quantity whatever is on the drawing, so the
          stack no longer reaches the line and that is not a debt appearing. And the way
          back, as a control and not as a gesture to guess: a reader who has pressed five
          rows should not have to remember which five. */}
      {filtered && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="measure-note min-w-0 flex-1 text-xs text-ink-faint">
            {t('netWorth.stack.filtered', { count: chosen.length, total: order.length })}
          </p>
          <Chip onClick={onShowAll}>{t('netWorth.stack.showAll')}</Chip>
        </div>
      )}
      {/* One sentence per band that has something to confess, naming it. The dashed
          stretch on the chart says where; only words can say why, and a reader who
          cannot see the chart has nothing else. */}
      {stale.map((band) => (
        <p key={band.key} className="mt-2 measure-note text-xs text-ink-faint">
          {t('netWorth.stack.staleBand', {
            band: band.label,
            date: formatDate(String(band.staleFrom)),
          })}
        </p>
      ))}
      {marked && <p className="mt-2 text-xs text-ink-faint">{t('netWorth.stack.outageOnTotal')}</p>}
    </>
  );
}

/**
 * What every band is worth on the day under the pointer, largest first, with the
 * total the header is showing and, when they part company, the debts between them.
 *
 * Ordered by that day's own figures rather than by the stack's order: the question a
 * reader asks of a date is what the wealth was mostly made of then, and a list frozen
 * in today's order answers it for today. Bands worth nothing that day are left out,
 * because a row of zeros is a row that has to be read before it can be skipped.
 */
function StackTooltip({
  active,
  payload,
  label,
  order,
  drawn,
  net,
  totalLabel,
}: {
  active?: boolean;
  payload?: Array<{ payload: StackPoint }>;
  label?: string;
  /** Every band of the answer, drawn or not: what the gross and the debts are read from. */
  order: StackBand[];
  /** The bands on screen, which are the ones named here. */
  drawn: StackBand[];
  net: boolean;
  totalLabel: string;
}) {
  const { t } = useTranslation('wealth');
  if (!active || !payload?.length) return null;
  const row = payload[0]!.payload;
  // The whole gross, and never the sum of the bands on screen: the head of this bubble is
  // the real total, so the shares under it have to be shares of the same thing, and the
  // gap the last row calls a debt has to be the real gap.
  const gross = order.reduce((acc, band) => acc + (row.parts[band.key] ?? 0), 0);
  const debts = gross - row.value;
  const shown = drawn
    .filter((band) => (row.parts[band.key] ?? 0) > 0)
    .sort((a, b) => (row.parts[b.key] ?? 0) - (row.parts[a.key] ?? 0));
  // What the filter took off the picture, in one figure, so the rows on screen plus this
  // one plus the debts still come back to the total at the head.
  const withheld = order
    .filter((band) => !drawn.includes(band))
    .reduce((acc, band) => acc + (row.parts[band.key] ?? 0), 0);
  return (
    <TooltipShell
      title={formatDate(Number(label))}
      // Whole euros, as the bands and the legend already write them: a total in cents
      // over rows rounded to the euro cannot be checked against them.
      total={{ label: totalLabel, value: formatEur(row.value, { decimals: 0 }) }}
    >
      {shown.map((band) => (
        <div key={band.key} className="flex items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: band.color }} />
          <span className="flex-1 text-ink-soft">{band.label}</span>
          <span className="tnum text-ink-faint">
            {gross > 0 ? formatPercent(((row.parts[band.key] ?? 0) / gross) * 100, 1) : '—'}
          </span>
          <span className="tnum text-ink">
            {formatEur(row.parts[band.key] ?? 0, { decimals: 0 })}
          </span>
        </div>
      ))}
      {/* Only on the net side, and there only where the two curves part company: a
          permanent row reading "0" would teach the reader to stop looking at the one place
          a liability shows up here.

          `net` and not the gap alone, and that half is not decoration. The gap is a debt
          only where the total line *is* a net worth and the bands are the gross assets
          under it. Where the two are the same quantity read two ways, a category's own
          curve against the accounts filed in it, any difference between them is the two
          disagreeing, and calling it a debt names the wrong thing: a few hundred euros
          between a modelled history and the accounts' typed balances would print "Dont
          dettes" on a category of passbooks. */}
      {withheld > 0.5 && (
        <div className="flex items-center gap-2">
          <span className="flex-1 text-ink-soft">{t('netWorth.stack.hidden')}</span>
          <span className="tnum text-ink-faint">
            {gross > 0 ? formatPercent((withheld / gross) * 100, 1) : '—'}
          </span>
          <span className="tnum text-ink-faint">{formatEur(withheld, { decimals: 0 })}</span>
        </div>
      )}
      {net && debts > 0.5 && (
        <div className="mt-1 flex items-center gap-2 border-t border-line pt-1">
          <span className="flex-1 text-ink-soft">{t('netWorth.stack.debts')}</span>
          <span className="tnum text-ink">{formatEur(-debts, { decimals: 0 })}</span>
        </div>
      )}
      {row.incomplete && (
        <p className="mt-1 max-w-56 text-ink-soft">{t('freshness.outagePoint')}</p>
      )}
    </TooltipShell>
  );
}
