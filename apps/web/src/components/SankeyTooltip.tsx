import { formatEur } from '../lib/format';
import { TooltipCard } from './analytics/chartKit';

/**
 * What recharts hands over for a hovered Sankey band: a link has both ends, a node has a
 * name.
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
 * One component for the two diagrams. The Budget page draws real transactions and the
 * simulator draws amounts typed in the page, which is the whole of the difference between
 * them and is the `typedInPage` prop `TooltipCard` reads.
 */
export function SankeyTooltip({
  active,
  payload,
  typedInPage = false,
}: {
  active?: boolean;
  payload?: Array<{ payload: SankeyHover }>;
  typedInPage?: boolean;
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  const label = p.source && p.target ? `${p.source.name} → ${p.target.name}` : p.name;
  const amount = formatEur(p.value ?? 0);
  return (
    <TooltipCard typedInPage={typedInPage}>
      <span className="text-ink-soft">{label} · </span>
      <span className="tnum font-medium text-ink">{amount}</span>
    </TooltipCard>
  );
}
