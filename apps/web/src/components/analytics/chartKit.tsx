import { dateFormatter, dateLocale, readDateFormat, formatDate } from '../../lib/preferences';
import { TOOLTIP_CARD } from '../../lib/chart';
import { formatNumber } from '../../lib/format';
import { MoneyText, PlainAmounts } from '../../lib/privacy';

// Month and four-digit year: "avr. 11" reads as the 11th of April.
export function useMonthTick() {
  const dateFmt = readDateFormat();
  return (v: string | number) =>
    dateFmt === 'locale'
      ? dateFormatter(dateLocale(), {
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        }).format(new Date(v))
      : formatDate(v, dateFmt);
}

// One decimal, in the reader's number format.
export const oneDecimal = (n: number) => formatNumber(n, { decimals: 1 });

/**
 * A cell painted in its own polarity, the strongest cell of the grid at `--tint-max` of
 * the accent and every other one at its share of that.
 *
 * The ceiling is a token and not a number written here because it is an arithmetic bound,
 * not a taste: figures are drawn on these cells in `--ink`, and the accent mixed into
 * `--surface` walks the ground towards the middle of the luminance scale, which is exactly
 * where an ink holds least. `--tint-max` is, per palette, the largest share that still
 * leaves `--ink` 4.5:1 on both accents. `tintedCells.test.ts` holds the arithmetic.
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

/**
 * A cell no figure is drawn on, so not held to `--tint-max`: the whole accent, at the root
 * of its share so a small month still shows on a dark ground.
 */
export function swatchCell(strength: number | null, positive: boolean): React.CSSProperties {
  if (strength == null) return {};
  const share = Math.round(Math.sqrt(Math.min(Math.max(strength, 0), 1)) * 100);
  const color = positive ? 'var(--positive)' : 'var(--negative)';
  return { backgroundColor: `color-mix(in srgb, ${color} ${share}%, transparent)` };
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
 * The card every hover bubble in this app is drawn in, and the one place that decides
 * whether a figure inside one shows or hides.
 *
 * Asking each bubble to mask its own figures was a rule applied in one place out of
 * ten: eleven charts wrapped their formatter, « Frais payés par an » did not, and
 * nothing said so. Here a bubble gains the behaviour by being a bubble.
 *
 * `typedInPage` is the one exception: the standalone calculators plot nothing but what
 * the reader has just typed into the fields beside the chart, so masking the bubble
 * hides nothing the page is not showing and costs them the tool. Monte-Carlo does NOT
 * carry it, its inputs come from the portfolio.
 */
export function TooltipCard({
  typedInPage = false,
  children,
}: {
  typedInPage?: boolean;
  children: React.ReactNode;
}) {
  // `MoneyText` reaches the words written in the bubble; `PlainAmounts` reaches the
  // components in it, which mask the figure they are handed.
  const card = (
    <div className={TOOLTIP_CARD}>
      <MoneyText>{children}</MoneyText>
    </div>
  );
  return typedInPage ? <PlainAmounts>{card}</PlainAmounts> : card;
}

/**
 * The card above, plus the line naming what is hovered.
 *
 * `title` is optional because a chart hovered slice by slice has no shared label to
 * show, a pie hands `content` no `label` at all, and an always-drawn heading
 * would put an empty line above the rows there. Absent, the rows stand alone.
 *
 * `total` puts the figure the rows add up to at the right end of that same line, the day
 * on the left, 1 line instead of 2. Only a bubble whose head really is the total of
 * its own rows passes it: through `ChartTooltip` the first row is one series among
 * several, or the only one, and a heading promising a sum the rows do not make would be
 * worse than the line it saves.
 */
export function TooltipShell({
  title,
  total,
  typedInPage,
  children,
}: {
  title?: React.ReactNode;
  total?: { label: string; value: React.ReactNode };
  typedInPage?: boolean;
  children: React.ReactNode;
}) {
  const titled = title != null && title !== '';
  return (
    <TooltipCard typedInPage={typedInPage}>
      {(titled || total) && (
        <div
          // Wrapping, because an unshrinkable heading sets the card's width whatever room
          // the chart has: the longest of these pairs hung 12 px off a 390 px screen.
          className={`mb-1 flex flex-wrap items-baseline gap-x-3 font-medium text-ink${
            total ? ' border-b border-line pb-1' : ''
          }`}
        >
          <span>
            <MoneyText>{title}</MoneyText>
          </span>
          {total && (
            <span className="ml-auto flex items-baseline gap-1.5">
              <span className="font-normal text-ink-soft">{total.label}</span>
              <span className="tnum">
                <MoneyText>{total.value}</MoneyText>
              </span>
            </span>
          )}
        </div>
      )}
      <div className="space-y-0.5">{children}</div>
    </TooltipCard>
  );
}

/**
 * One series inside a hover bubble: its colour as a dot, its name, its figure.
 *
 * The dot is the only thing the series colour paints. It is a shape rather than a
 * word, so it owes 3:1 and not 4.5:1, and the two texts take theme ink instead,
 * which is the whole reason `ChartTooltip` exists (the reasoning is written there).
 *
 * `value` is a node and not a string because a formatted amount can arrive with a unit
 * beside it. It arrives as a prop, out of the card's reach, so the row masks it, the
 * card still decides, through `PlainAmounts`.
 */
export function Row({
  color,
  label,
  value,
}: {
  color: string;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
      <span className="flex-1 text-ink-soft">{label}</span>
      <span className="tnum text-ink">
        <MoneyText>{value}</MoneyText>
      </span>
    </div>
  );
}
