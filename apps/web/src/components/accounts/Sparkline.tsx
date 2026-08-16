import { useTranslation } from 'react-i18next';
import { Line, LineChart, ResponsiveContainer } from 'recharts';

/**
 * Mini trend line, no axes.
 *
 * `name` is the line it belongs to, and it is not optional: recharts draws every chart
 * as a `<svg role="application" tabindex="0">`, so this lands in the tab order, and an
 * `application` announces its name and never its contents. One per row, so the row's own
 * name is what tells them apart.
 *
 * `pointer-events-none` is the answer to the one touch-target question this app had left
 * open: at 96 x 28 it is under the 44px floor on a coarse pointer, and it is the height
 * of the row it is drawn in, so growing it grows every row. What a tap on it does was
 * measured rather than argued about: it opens nothing, navigates nowhere and changes no
 * text: there is no `Tooltip` here and no `onClick`, so the whole of it is recharts
 * drawing its own `recharts-active-dot`, a 4px circle carrying nothing. A region that
 * accepts no pointer action is not a target, and this is how it stops accepting one:
 * the press falls through to the record card, which is what the reader was aiming at
 * anyway. The keyboard layer is untouched, and `pointer-events` says nothing about focus,
 * so the trend keeps the tab stop and the name it was given.
 *
 * It lives beside the table of assets rather than on the page it was written for: the
 * trend is the column the maintainer kept of `/positions`, and it is drawn wherever that
 * table lists held lines, which is now an account's own tab and the overview of every
 * line at once.
 */
export function Sparkline({ data, up, name }: { data: number[]; up: boolean; name: string }) {
  const { t } = useTranslation('wealth');
  if (data.length < 2) return <span className="block text-right text-xs text-ink-faint">—</span>;
  const color = up ? 'var(--positive)' : 'var(--negative)';
  const chartData = data.map((value, i) => ({ i, value }));
  return (
    <ResponsiveContainer width="100%" height="100%" className="pointer-events-none">
      <LineChart
        aria-label={t('positions.trendOf', { name })}
        data={chartData}
        margin={{ top: 2, right: 2, bottom: 2, left: 2 }}
      >
        <Line
          type="monotone"
          dataKey="value"
          stroke={color}
          strokeWidth={1.5}
          dot={false}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
