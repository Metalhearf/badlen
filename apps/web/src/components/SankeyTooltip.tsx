import { TOOLTIP_CARD } from '../lib/chart';
import { formatEur } from '../lib/format';
import { Money } from '../lib/privacy';

/**
 * What recharts hands over for a hovered Sankey band: a link has both ends, a node has
 * a name. Not exported: nothing outside this file draws one, and a cleanup that leaves
 * a new export nobody reaches would be undoing itself.
 */
interface SankeyHover {
  name?: string;
  value?: number;
  source?: { name: string };
  target?: { name: string };
}

/**
 * What a hovered flow says: where it comes from and where it goes, then its amount.
 *
 * One component for the two diagrams. The Budget page draws real transactions, so its
 * amounts obey the privacy switch like every other figure on the screen; the budget
 * simulator draws amounts the holder typed himself, which nothing has to hide. That
 * single difference is the `money` prop, and it is the only reason these were two
 * copies of the same twenty lines.
 */
export function SankeyTooltip({
  active,
  payload,
  money = false,
}: {
  active?: boolean;
  payload?: Array<{ payload: SankeyHover }>;
  money?: boolean;
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  const label = p.source && p.target ? `${p.source.name} → ${p.target.name}` : p.name;
  const amount = formatEur(p.value ?? 0);
  return (
    <div className={TOOLTIP_CARD}>
      <span className="text-ink-soft">{label} · </span>
      <span className="tnum font-medium text-ink">{money ? <Money>{amount}</Money> : amount}</span>
    </div>
  );
}
