import { clsx } from 'clsx';
import { TIER_ICONS } from '../icons';

/**
 * Mark per tier, in reading order. Deliberately not podium medals: bronze, silver
 * and gold encode a *rank*, so tier 1 would greet a newcomer with a third place.
 * A growing thing reads as a path instead, and the trophy closes it.
 */
export function TierMark({ tier, className }: { tier: number; className?: string }) {
  const Icon = TIER_ICONS[tier - 1] ?? TIER_ICONS[0]!;
  return <Icon aria-hidden className={clsx('text-brand', className)} />;
}

/**
 * Progress ring: a track, an arc for the share done, and whatever the caller puts
 * in the middle (the tier medal in the sidebar, a percentage on the page). Drawn
 * from -90 degrees so the arc starts at twelve o'clock.
 */
export function TierRing({
  pct,
  size = 40,
  stroke = 3.5,
  className,
  children,
}: {
  pct: number;
  size?: number;
  stroke?: number;
  className?: string;
  children?: React.ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const filled = (Math.min(100, Math.max(0, pct)) / 100) * c;

  return (
    <div className={clsx('relative shrink-0', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--surface-2)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--brand)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${filled} ${c - filled}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="transition-[stroke-dasharray] duration-500"
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center leading-none">{children}</span>
    </div>
  );
}
