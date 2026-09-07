import { chartNumber, formatEur } from './format';

/**
 * The one card every hover bubble in this app is drawn in.
 *
 * There is no second spelling of it any more. `TOOLTIP_STYLE` used to be this same
 * card as a `contentStyle` object, for the charts that let recharts render the bubble
 * itself -- and that renderer is exactly what made an amount unreadable: it writes
 * each item with the colour of its own series, or a literal `#000` when the series
 * declares none, and an inline colour on the item is past the reach of any wrapper
 * style. So the object is gone and every chart draws its bubble through
 * `components/ChartTooltip.tsx`, which is where that reasoning is written out.
 *
 * `text-xs` is the 12 px the object carried.
 */
export const TOOLTIP_CARD =
  'rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]';

/** Every axis label in the app: faint ink at 11 px. */
export const AXIS_TICK = { fill: 'var(--ink-faint)', fontSize: 11 };

/**
 * The dressing every axis in the app wears: faint labels, and neither the tick
 * marks nor the axis rule, because the grid already carries the reading.
 *
 * Spread it, do not wrap it: recharts identifies `<XAxis>` and the rest by the
 * child's own component type, so an axis returned from a wrapper component is
 * not seen at all. Only the props travel.
 */
export const AXIS = { tickLine: false, axisLine: false, tick: AXIS_TICK };

/** Horizontal rules only, in the theme's hairline colour. */
export const GRID = { vertical: false, stroke: 'var(--line)' };

/**
 * The euro y-axis of the simulators: compact amounts, no privacy masking, because a
 * simulated future is not the holder's money and blanking it would empty the chart.
 */
export const EUR_TICK = (v: number) => formatEur(v, { compact: true });

/**
 * Whether compact notation can still tell this axis's ticks apart.
 *
 * `compact` keeps one decimal of its own unit, so a "k" axis resolves to 100 € and
 * nothing finer: 1 000 and 1 020 both come out `1 k €`. On the Crypto category, whose
 * curve runs from 1 000 to 1 020, that put two graduations reading `1 k €` one above the
 * other -- an axis that says the same thing twice says nothing.
 *
 * The unit comes from the amounts, the step from the domain, and neither can be read
 * inside a tick formatter: recharts hands it one value at a time and never its
 * neighbours. So the decision is taken here, once, from the domain the caller knows, and
 * an axis it would collapse writes whole euros instead. Five ticks is recharts' own
 * default `tickCount`, which makes the step a quarter of the domain.
 */
function compactResolves([min, max]: [number, number]): boolean {
  const largest = Math.max(Math.abs(min), Math.abs(max));
  const unit = largest >= 1000 ? 10 ** (3 * Math.floor(Math.log10(largest) / 3)) : 1;
  return (max - min) / 4 >= unit / 10;
}

/**
 * The euro y-axis of the screens that read real holdings: the same compact amounts,
 * blanked by the privacy switch like the figures above the chart.
 *
 * The gutter is a parameter because the labels do not all need the same room: 44 px
 * fits a plain number, 48 px the usual "1,2 M", 52 px a wider one. An axis that has had
 * to drop compact notation gets 68 px instead of whatever it asked for, because that is
 * what a label like `1 020 €` needs where `1 k €` fitted in 48; it takes the wider of the
 * two rather than the caller's number, the caller's being about the compact form.
 *
 * `domain` is optional and only the two curves framed on their own data pass it: an axis
 * anchored at zero always spans enough to resolve, and one that is handed nothing keeps
 * exactly the compact form it has always had.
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
 * The body of the tooltip of a chart that draws one euro series: the hovered amount,
 * blanked by the privacy switch like the figures above the chart, then the name of
 * the series.
 *
 * The name arrives already translated rather than as a key, because that is the only
 * part these charts do not share: the amount is formatted the same way on net worth,
 * on an account's performance, on its fees and on a position's history, and the four
 * of them said it in four copies of the same three lines.
 */
export const eurTooltip =
  (pf: { amount: (formatted: string) => string }, label: string) =>
  (v: unknown): [string, string] => [pf.amount(formatEur(chartNumber(v))), label];

/** Tooltip cursor over a line or an area: a vertical rule at the hovered date. */
export const LINE_CURSOR = { stroke: 'var(--line-strong)' };

/** Tooltip cursor over bars: the hovered band tinted, since a rule would hide in them. */
export const BAR_CURSOR = { fill: 'var(--surface-2)' };

/**
 * Draw a reference marker over the chart graphics rather than under them.
 *
 * This is `isFront` from recharts 2, which recharts 3 replaced with a z-index:
 * SVG has no `z-index`, so recharts now renders each layer into its own portal
 * and orders them by this number. Any value above the default 0 puts the marker
 * in front, which is all the dots that mark a drawdown trough or a buy/sell lot
 * need.
 */
export const IN_FRONT = { zIndex: 1 } as const;
