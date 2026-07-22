import type { CSSProperties } from 'react';

/** Shared Recharts <Tooltip> contentStyle: themed surface, subtle border, mono-friendly size. */
export const TOOLTIP_STYLE: CSSProperties = {
  background: 'var(--surface)',
  border: '1px solid var(--line-strong)',
  borderRadius: 'var(--radius-sm)',
  fontSize: 12,
  color: 'var(--ink)',
};
