import type { CSSProperties } from 'react';

/** Shared Recharts <Tooltip> contentStyle: themed surface, subtle border, mono-friendly size. */
export const TOOLTIP_STYLE: CSSProperties = {
  background: 'var(--surface)',
  border: '1px solid var(--line-strong)',
  borderRadius: 'var(--radius-sm)',
  fontSize: 12,
  color: 'var(--ink)',
};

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
