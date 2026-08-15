import type { CSSProperties } from 'react';
import { formatEur } from './format';

/** Shared Recharts <Tooltip> contentStyle: themed surface, subtle border, mono-friendly size. */
export const TOOLTIP_STYLE: CSSProperties = {
  background: 'var(--surface)',
  border: '1px solid var(--line-strong)',
  borderRadius: 'var(--radius-sm)',
  fontSize: 12,
  color: 'var(--ink)',
};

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
 * The euro y-axis of the screens that read real holdings: the same compact amounts,
 * blanked by the privacy switch like the figures above the chart.
 *
 * The gutter is a parameter because the labels do not all need the same room: 44 px
 * fits a plain number, 48 px the usual "1,2 M", 52 px a wider one.
 */
export const eurAxis = (pf: { axis: (formatted: string) => string }, width = 48) => ({
  ...AXIS,
  width,
  tickFormatter: (v: number) => pf.axis(EUR_TICK(v)),
});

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
