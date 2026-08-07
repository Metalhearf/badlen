import { formatEur, formatPercent } from '../lib/format';
import { Money } from '../lib/privacy';

/** What a hovered share says about itself, whichever ring it belongs to. */
export interface DonutShare {
  label: string;
  value: number;
  /** Percentage of the ring's own denominator, already out of 100. */
  pct: number;
}

/**
 * What a hovered slice says: its name, its amount and its share.
 *
 * One component rather than one per ring. The allocation on Synthèse and the
 * distribution of a category both hand Recharts a `<Tooltip content={…}>`, and two
 * copies of these six lines would be two rings whose hover looks alike until the day
 * one of them gains a decimal.
 */
export function DonutTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: DonutShare }>;
}) {
  if (!active || !payload?.length) return null;
  const share = payload[0]!.payload;
  return (
    <div className="rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]">
      <p className="font-medium text-ink">{share.label}</p>
      <p className="tnum text-ink-soft">
        <Money>{formatEur(share.value)}</Money> · {formatPercent(share.pct)}
      </p>
    </div>
  );
}
