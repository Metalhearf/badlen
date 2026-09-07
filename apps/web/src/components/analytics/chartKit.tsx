import { dateLocale, readDateFormat, formatDate } from '../../lib/prefs';
import { TOOLTIP_CARD } from '../../lib/chart';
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

/**
 * A cell painted in its own polarity: green for a gain, terracotta for a loss, the
 * strongest cell of the grid at `--tint-max` of the accent and every other one at its
 * share of that.
 *
 * The ceiling is a token and not a number written here because it is not a taste, it is
 * an arithmetic bound: figures are drawn on these cells in `--ink`, and the accent mixed
 * into `--surface` walks the ground towards the middle of the luminance scale, which is
 * exactly where an ink holds least. A flat 50% put the strongest cell at 1.31:1 on the
 * twenty-four palettes. `--tint-max` is, per palette, the largest share that still leaves
 * `--ink` 4.5:1 on both accents, never above 50%; ten palettes keep
 * that 50% untouched and solarized, whose ink has the least room, comes down to 13%.
 * `tintedCells.test.ts` holds the arithmetic.
 *
 * `strength` is 0 to 1, `null` for a cell with no value, which stays untinted.
 */
export function tintCell(strength: number | null, positive: boolean): React.CSSProperties {
  if (strength == null) return {};
  const share = Math.round(Math.min(Math.max(strength, 0), 1) * 100) / 100;
  const color = positive ? 'var(--positive)' : 'var(--negative)';
  return {
    backgroundColor: `color-mix(in srgb, ${color} calc(var(--tint-max) * ${share}), transparent)`,
  };
}

// A monthly return in percent, its tint saturating at 8%.
export function monthTint(v: number | null): React.CSSProperties {
  return tintCell(v == null ? null : Math.min(Math.abs(v) / 8, 1), v != null && v >= 0);
}

export function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <li className="flex items-center gap-2">
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
      <span>{label}</span>
    </li>
  );
}

/**
 * The card every hover bubble in this app is drawn in, and the line naming what is
 * hovered.
 *
 * `title` is optional because a chart hovered slice by slice has no shared label to
 * show -- a pie hands `content` no `label` at all -- and an always-drawn heading
 * would put an empty line above the rows there. Absent, the rows stand alone.
 */
export function TooltipShell({
  title,
  children,
}: {
  title?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className={TOOLTIP_CARD}>
      {title != null && title !== '' && <p className="mb-1 font-medium text-ink">{title}</p>}
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

/**
 * One series inside a hover bubble: its colour as a dot, its name, its figure.
 *
 * The dot is the only thing the series colour paints. It is a shape rather than a
 * word, so it owes 3:1 and not 4.5:1, and the two texts take theme ink instead --
 * which is the whole reason `ChartTooltip` exists (the reasoning is written there).
 *
 * `value` is a node and not a string because a formatted amount can arrive with a
 * unit beside it; `money` masks it under the privacy switch, for the readings that
 * are the holder's own money rather than a simulated future.
 */
export function Row({
  color,
  label,
  value,
  money = false,
}: {
  color: string;
  label: string;
  value: React.ReactNode;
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
