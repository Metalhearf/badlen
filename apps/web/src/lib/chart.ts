import { chartNumber, formatEur } from './format';

/**
 * The one card every hover bubble in this app is drawn in, through
 * `components/ChartTooltip.tsx`. `contentStyle` cannot spell it: recharts' own renderer
 * writes each item with the colour of its series, past the reach of any wrapper style.
 */
export const TOOLTIP_CARD =
  'rounded-[var(--radius-sm)] border bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]';

/** Every axis label in the app: faint ink at 11 px. */
export const AXIS_TICK = { fill: 'var(--ink-faint)', fontSize: 11 };

/**
 * The dressing every axis in the app wears: faint labels, and neither the tick marks nor
 * the axis rule, because the grid already carries the reading.
 *
 * Spread it, do not wrap it: recharts identifies `<XAxis>` by the child's own component
 * type, so an axis returned from a wrapper component is not seen at all.
 */
export const AXIS = { tickLine: false, axisLine: false, tick: AXIS_TICK };

/**
 * A date x-axis that places each row at its date rather than one slot per row: a history
 * is daily for its last year and monthly before, so a category axis gave the earlier years
 * a sliver of the width. Ticks and tooltip labels receive the timestamp, not the string.
 * Spread it beside `AXIS`.
 */
export const TIME_AXIS = {
  dataKey: (row: { date: string }) => Date.parse(row.date),
  type: 'number',
  // Not linear: recharts would then draw evenly spaced instants, where a time scale keeps
  // ticking at the rows' own dates, thinned by `minTickGap` as the category axis was.
  scale: 'time',
  domain: ['dataMin', 'dataMax'],
} as const;

/**
 * Where a time axis is labelled: `count` evenly spaced instants from the first row to the
 * last. Without explicit ticks recharts builds one per row and measures each label, which
 * is 230 to 446 forced layouts in one task on a chart of daily points.
 */
export function timeTicks(rows: readonly { date: string }[], count = 5): number[] {
  if (rows.length === 0) return [];
  const first = Date.parse(rows[0]!.date);
  const span = Date.parse(rows[rows.length - 1]!.date) - first;
  if (rows.length === 1 || span <= 0) return [first];
  return Array.from({ length: count }, (_, i) => first + (span * i) / (count - 1));
}

/** Horizontal rules only, in the theme's hairline colour. */
export const GRID = { vertical: false, stroke: 'var(--line)' };

/** The euro y-axis of the simulators: compact amounts, and no privacy masking since a
 * simulated future is not the holder's money. */
export const EUR_TICK = (v: number) => formatEur(v, { compact: true });

/**
 * Whether compact notation can still tell this axis's ticks apart. `compact` keeps one
 * decimal of its own unit, so a "k" axis resolves to 100 € and nothing finer, and a curve
 * with a narrow range draws the same graduation twice.
 *
 * Neither the unit nor the step can be read inside a tick formatter, recharts handing it
 * one value at a time, so the decision is taken here from the domain the caller knows.
 * Five ticks is recharts' own default `tickCount`.
 */
function compactResolves([min, max]: [number, number]): boolean {
  const largest = Math.max(Math.abs(min), Math.abs(max));
  const unit = largest >= 1000 ? 10 ** (3 * Math.floor(Math.log10(largest) / 3)) : 1;
  return (max - min) / 4 >= unit / 10;
}

/**
 * The euro y-axis of the screens that read real holdings: the same compact amounts,
 * blanked by the privacy switch.
 *
 * `width` is about the compact form, so an axis that has had to drop compact notation
 * widens to fit a full amount. Only the curves framed on their own data pass `domain`: an
 * axis anchored at zero always spans enough to resolve.
 */
export const eurAxis = (
  pf: { axis: (formatted: string) => string },
  width = 48,
  domain?: [number, number],
) => {
  const dense = domain !== undefined && !compactResolves(domain);
  return {
    ...AXIS,
    width: dense ? Math.max(width, 68) : width,
    tickFormatter: (v: number) => pf.axis(dense ? formatEur(v, { decimals: 0 }) : EUR_TICK(v)),
  };
};

/**
 * The body of the tooltip of a chart that draws one euro series: the hovered amount, then
 * the name of the series, already translated. The privacy switch is `TooltipCard`'s
 * business, not a formatter's.
 */
export const eurTooltip =
  (label: string) =>
  (v: unknown): [string, string] => [formatEur(chartNumber(v)), label];

/** Tooltip cursor over a line or an area: a vertical rule at the hovered date. */
export const LINE_CURSOR = { stroke: 'var(--line-strong)' };

/** Tooltip cursor over bars: the hovered band tinted, since a rule would hide in them. */
export const BAR_CURSOR = { fill: 'var(--surface-2)' };

/**
 * Draw a reference marker over the chart graphics rather than under them. SVG has no
 * `z-index`, so recharts renders each layer into its own portal and orders them by this
 * number; any value above the default 0 puts the marker in front.
 */
export const IN_FRONT = { zIndex: 1 } as const;
