import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, ComposedChart, Line, Tooltip, XAxis, YAxis } from 'recharts';
import { OutageDot, hasOutagePoint, outageDash, outageSplit } from './OutageMark';
import { TooltipShell } from './analytics/chartKit';
import { formatEur, formatPercent } from '../lib/format';
import { Money, usePrivacyFormat } from '../lib/privacy';
import { formatDate } from '../lib/prefs';
import { AXIS, eurAxis, LINE_CURSOR } from '../lib/chart';
import { ChartFrame } from './ChartFrame';

/**
 * One curve taken apart: one band per part, stacked to the whole, in euros.
 *
 * Two callers ask it two questions of two different grains. The wealth curve of the
 * dashboard divides into asset categories -- the same decomposition the allocation drift
 * of /evolution draws in percentages, from the same reading of the same stored points.
 * A category's own curve divides into the accounts filed under it, which is the question
 * a reader asks of Livrets ("which of these is the LDDS and which the LEP") and cannot
 * ask of a total. Both are the figure above them taken apart, so both are kept in euros:
 * a share tells the reader that property is three quarters of what they own, and only an
 * amount tells them whether that quarter grew because the rest fell.
 *
 * What a band *is* therefore belongs to the caller, and is handed in as `bands`: its key,
 * the words that name it, its colour, and what has to be said about the figure behind it.
 * Nothing here knows a category from an account, which is what lets one drawing answer at
 * both levels rather than two drawings drifting apart.
 *
 * A debt is not a band. The bands are what is owned, so their top is the gross total; the
 * total line drawn over them is the curve the header is set to, and on the net side it
 * runs below the stack by exactly the outstanding debts. That gap is the one honest place
 * a liability can be read on a chart of assets, and the tooltip names it in words rather
 * than leaving it to be measured by eye.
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
 * `staleFrom` is the one thing a band may have to confess about itself, and it exists
 * because a stacked band is read far more literally than a total is. A stretch drawn flat
 * on a total is a stretch the eye cannot impute to anything; the same stretch inside a
 * band called "Livret A · Banque du Martinet" is a claim about that account. So a band whose
 * figure can no longer be updated -- a closed account whose whole value was a balance
 * somebody typed -- says from which day, and the drawing marks that stretch instead of
 * drawing it as solid as a measured one.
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
 * The order the bands are laid out in, heaviest at the bottom.
 *
 * Not the order they were handed in, which for the wealth would put the two cash
 * categories under the property that is three quarters of the drawing: the thin bands
 * would then be squeezed between two masses, where a band worth one percent is a line
 * nobody can follow. Sorted by what each band is worth at the last drawn point, so the
 * base is the steadiest part of the stack and the fine bands surface where there is room
 * to see them. Ties keep the order they arrived in, so two equal bands never swap places
 * between two renders.
 *
 * Which bands there *are* is not decided here and deliberately: at the account level the
 * caller has already folded whatever did not fit (see `MAX_STACK_BANDS`), because that
 * choice needs the figures of every day and not only of the last one.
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
 * column -- the reader could not see the +9,49 % printed above it. Framing on the lines
 * gives the movements the height, and costs the bottom band its honesty: its thickness no
 * longer says what it is worth, only how it moved. The legend under the drawing still
 * prints its amount, which is where that figure is read.
 *
 * Every edge and the total, never "the bottom band's top": on a net curve whose debts
 * outweigh what is owned the total runs below every band, possibly below zero, and the
 * frame has to reach it. A window where nothing moved returns a zero-height stretch, which
 * the axis widens around the value rather than collapsing (see the `domain` below).
 */
export function stackSpan(points: StackPoint[], order: StackBand[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const point of points) {
    let edge = 0;
    lo = Math.min(lo, point.value);
    hi = Math.max(hi, point.value);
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
}: {
  points: StackPoint[];
  bands: StackBand[];
  gradientId: string;
  chartHeightClass: string;
  formatTick: (v: string) => string;
  name: string;
  totalLabel: string;
  net: boolean;
  latestGross: number;
}) {
  const pf = usePrivacyFormat();
  const order = useMemo(() => stackOrder(bands, points), [bands, points]);
  /**
   * The band the pointer is resting on in the legend, dimmed away from everywhere
   * else. Four of six bands can be a couple of pixels thick on a real portfolio, and
   * "which one is the crowdlending" is then a question the eye cannot answer.
   *
   * Decoration and nothing else, on purpose: it carries no figure and reveals no
   * value, so a thumb with no hover and a reader on the keyboard lose nothing by
   * never triggering it. Every amount it could have shown is already printed on the
   * very row that triggers it.
   */
  const [focus, setFocus] = useState<string | null>(null);
  // The total line is split the same way the plain curve is: the stretches between
  // two complete points, and the stretches that touch a point taken while a source
  // was down. Same mark, same meaning, on both views of one curve.
  //
  // The same rows carry one more key per band that has something to confess: the height
  // of that band's own top edge, on the days its figure is a memory rather than a
  // measurement. A stacked `Area` cannot be dashed over part of itself, so the marked
  // stretch is redrawn as a line on top of it -- which is exactly how the outage mark
  // rides the filled curve of the plain reading (`OutageMark`).
  const rows = useMemo(() => {
    const stale = order.filter((b) => b.staleFrom);
    return outageSplit(points, (p) => p.value).map((row) => {
      if (stale.length === 0) return row;
      const tops: Record<string, number | null> = {};
      let cumulative = 0;
      for (const band of order) {
        cumulative += row.parts[band.key] ?? 0;
        if (band.staleFrom) {
          tops[staleKey(band.key)] = row.date >= band.staleFrom ? cumulative : null;
        }
      }
      return { ...row, ...tops };
    });
  }, [points, order]);
  const marked = hasOutagePoint(points);
  const span = useMemo(() => stackSpan(points, order), [points, order]);

  return (
    <>
      <ChartFrame className={chartHeightClass} name={name}>
        <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <defs>
            {/* One gradient per band rather than one flat fill: the fill runs from
                the band's own top edge to its own bottom edge (the gradient box is
                the band, not the chart), so each ribbon is lit along the line that
                bounds it and the boundary between two neighbours reads as an edge
                instead of a change of tint.

                The line is what is read, and the fill only says which side of it a
                band is on. That is why the stops are this low: in a stack every
                boundary already *is* a band's own stroke, so a fill dense enough to
                be a surface does not draw the frontiers, it drowns them. Measured
                over the twenty-four palettes on the seeded portfolio's six bands,
                the stroke against what sits immediately above it was under 3:1 on
                108 of 144 frontiers when the band was filled from 0.9 down to 0.55
                — one of them at 1.00:1, a boundary that was not there at all — and
                on 20 of 144 with the values below, and not one of the 144 reads worse
                than it did. So no palette asks for stops of its own.

                The middle stop is what makes it a glow under the line rather than a
                wash. A straight ramp between the same two ends still sits near a
                sixth of the hue halfway down, which on the property that is three
                quarters of the drawing is a filled surface five hundred pixels tall;
                bending it here spends the colour in the first third of the band and
                leaves the rest to the card. And because the gradient box is the band,
                that first third is measured on the band: a sliver a few pixels thick
                is lit over the whole of itself and keeps the share of hue a mass gets
                only just beneath its line. */}
            {order.map((band) => (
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
          <XAxis dataKey="date" {...AXIS} minTickGap={40} tickFormatter={formatTick} />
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
            cursor={LINE_CURSOR}
            content={<StackTooltip order={order} net={net} totalLabel={totalLabel} />}
          />
          {order.map((band) => (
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
          {order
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
              it runs below it, and the distance between the two is the debts. */}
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
        </ComposedChart>
      </ChartFrame>
      <StackLegend
        order={order}
        points={points}
        latestGross={latestGross}
        totalLabel={totalLabel}
        marked={marked}
        onFocus={setFocus}
      />
    </>
  );
}

/**
 * The row key carrying one band's own top edge on the days its figure is a memory.
 *
 * Prefixed, so it can never collide with a band key: an account id is a cuid and a
 * category is one word, and neither starts with this.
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
 * bands too -- eight categories is all the wealth can ever have, and a reader can hold
 * thirty accounts in one of them, past the ten hues the palette holds. Folding is
 * therefore a real thing that happens, and it happens *before* this drawing, where the
 * figures of every day are known: the caller hands in one band standing for the rest,
 * already named and already summed (`AccountPerformanceService.compositionOf`). Which is
 * what keeps the old promise's substance -- the legend, the chart and the tooltip draw one
 * and the same list, so no one of them can contradict another.
 */
function StackLegend({
  order,
  points,
  latestGross,
  totalLabel,
  marked,
  onFocus,
}: {
  order: StackBand[];
  points: StackPoint[];
  latestGross: number;
  totalLabel: string;
  marked: boolean;
  onFocus: (key: string | null) => void;
}) {
  const { t } = useTranslation('wealth');
  const latest = points[points.length - 1];
  const last = latest?.parts ?? {};
  const stale = order.filter((band) => band.staleFrom);
  return (
    <>
      {/* auto-fit over the card's own width, not a viewport breakpoint: this card is
          the whole page on a phone and seven tenths of it beside the allocation ring,
          so the same viewport gives the legend two very different widths. */}
      {/* 16rem is what the longest of these rows measures with its label written out
          in full ("Comptes courants", a share and an amount), so a column is never
          narrow enough to cut a category name down to "Comptes c...". A card 990px
          wide fits three of them, a phone one. */}
      <ul className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(16rem,1fr))] gap-x-5 gap-y-1.5 text-sm">
        {order.map((band) => {
          const value = last[band.key] ?? 0;
          return (
            <li
              key={band.key}
              className="flex items-center gap-2"
              onMouseEnter={() => onFocus(band.key)}
              onMouseLeave={() => onFocus(null)}
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: band.color }}
              />
              <span className="min-w-0 flex-1 truncate text-ink-soft">{band.label}</span>
              {/* A closed account still has a band, because the total above still counts
                  it. Saying so here is what stops the reader wondering why an account
                  they shut is in their composition. */}
              {band.archived && (
                <span className="shrink-0 rounded-full bg-surface-2 px-1.5 text-[0.65rem] text-ink-faint">
                  {t('netWorth.stack.archived')}
                </span>
              )}
              <span className="tnum shrink-0 text-xs text-ink-faint">
                {latestGross > 0 ? formatPercent((value / latestGross) * 100, 1) : '—'}
              </span>
              <span className="tnum shrink-0 text-ink">
                <Money>{formatEur(value, { decimals: 0 })}</Money>
              </span>
            </li>
          );
        })}
        {/* The curve drawn over the bands, named by the words the header names it with.
            On the gross side it rides the top of the stack and passes for its outline;
            on the net side it runs below it, and a line the legend never mentions is a
            series the reader cannot account for. The mark is a stroke and not a dot,
            because the thing drawn is a line and not a surface. No share: it is not a
            part of the whole the shares are taken of. */}
        {latest && (
          <li className="flex items-center gap-2">
            <span
              className="h-0.5 w-2.5 shrink-0 rounded-full"
              style={{ background: 'var(--ink)' }}
            />
            <span className="min-w-0 flex-1 truncate text-ink-soft">{totalLabel}</span>
            <span className="tnum shrink-0 text-ink">
              <Money>{formatEur(latest.value, { decimals: 0 })}</Money>
            </span>
          </li>
        )}
      </ul>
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
  net,
  totalLabel,
}: {
  active?: boolean;
  payload?: Array<{ payload: StackPoint }>;
  label?: string;
  order: StackBand[];
  net: boolean;
  totalLabel: string;
}) {
  const { t } = useTranslation('wealth');
  if (!active || !payload?.length) return null;
  const row = payload[0]!.payload;
  const gross = order.reduce((acc, band) => acc + (row.parts[band.key] ?? 0), 0);
  const debts = gross - row.value;
  const shown = order
    .filter((band) => (row.parts[band.key] ?? 0) > 0)
    .sort((a, b) => (row.parts[b.key] ?? 0) - (row.parts[a.key] ?? 0));
  return (
    <TooltipShell title={formatDate(String(label))}>
      <div className="mb-1 flex items-center gap-3 border-b border-line pb-1">
        <span className="flex-1 font-medium text-ink">{totalLabel}</span>
        <span className="tnum font-medium text-ink">{formatEur(row.value)}</span>
      </div>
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
          under it. Where the two are the same quantity read two ways -- a category's own
          curve against the accounts filed in it -- any difference between them is the two
          disagreeing, and calling it a debt names the wrong thing: measured on the seeded
          savings category, 428 EUR of disagreement between a modelled history and the
          accounts' typed balances printed "Dont dettes -428 EUR" on a passbook. */}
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
