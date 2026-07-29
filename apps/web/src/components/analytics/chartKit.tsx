import { dateLocale, readDateFormat, formatDate } from '../../lib/prefs';
import { formatNumber } from '../../lib/format';
import { Money } from '../../lib/privacy';

// Compact ticks (month + year) respecting the date format preference.
export function useMonthTick() {
  const dateFmt = readDateFormat();
  return (v: string) =>
    dateFmt === 'locale'
      ? new Intl.DateTimeFormat(dateLocale(), { month: 'short', year: '2-digit' }).format(
          new Date(v),
        )
      : formatDate(v, dateFmt);
}

// One decimal, French comma.
export const oneDecimal = (n: number) => formatNumber(n, { decimals: 1 });

// Cell background tint: green for a positive return, terracotta for a
// negative one; opacity (0 -> ~0.5) is proportional to |value| capped at 8%.
export function monthTint(v: number | null): React.CSSProperties {
  if (v == null) return {};
  const intensity = Math.round(Math.min(Math.abs(v) / 8, 1) * 50);
  const color = v >= 0 ? 'var(--positive)' : 'var(--negative)';
  return { backgroundColor: `color-mix(in srgb, ${color} ${intensity}%, transparent)` };
}

// Human note about which ETF proxies the world index (kept in sync with the API).
export const BENCHMARK_PROXY = 'CW8.PA';

export function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <li className="flex items-center gap-2">
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
      <span>{label}</span>
    </li>
  );
}

export function TooltipShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]">
      <p className="mb-1 font-medium text-ink">{title}</p>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

export function Row({
  color,
  label,
  value,
  money = false,
}: {
  color: string;
  label: string;
  value: string;
  money?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
      <span className="flex-1 text-ink-soft">{label}</span>
      <span className="tnum text-ink">{money ? <Money>{value}</Money> : value}</span>
    </div>
  );
}
