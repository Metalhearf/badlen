import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Line, LineChart, ResponsiveContainer } from 'recharts';
import { wholeEur } from '../../lib/chartData';
import { formatPct } from '../../lib/format';
import { useSpokenAmounts } from '../../lib/privacy';
import { useInGhost } from '../ghost/GhostPage';

/**
 * Mini trend line, no axes.
 *
 * `name` is the line it belongs to and is not optional: recharts draws every chart as an
 * `<svg role="application" tabindex="0">`, which lands in the tab order and announces its
 * name and never its contents.
 *
 * `pointer-events-none` is the answer to the touch-target question: the trend is under the
 * 36px floor and is the height of the row it is drawn in, so growing it grows every row.
 * It opens nothing, navigates nowhere and changes no text, no `Tooltip`, no `onClick`,
 * so a region that accepts no pointer action is not a target, and the press falls through
 * to the record card the reader was aiming at. `pointer-events` says nothing about focus,
 * so the trend keeps its tab stop and its name.
 *
 * What it plots is said in one sentence and no table: forty undated points tell a screen
 * reader nothing the two ends do not.
 */
export function Sparkline({ data, up, name }: { data: number[]; up: boolean; name: string }) {
  const { t } = useTranslation('wealth');
  const inGhost = useInGhost();
  const id = useId();
  const say = useSpokenAmounts();
  if (data.length < 2) return <span className="block text-right text-xs text-ink-faint">—</span>;
  // A flat line in a skeleton, without recharts: see ChartFrame.
  if (inGhost)
    return (
      <svg className="size-full" aria-hidden>
        <line x1="0" y1="50%" x2="100%" y2="50%" stroke="var(--ink)" strokeWidth={1.5} />
      </svg>
    );
  const color = up ? 'var(--positive)' : 'var(--negative)';
  const chartData = data.map((value, i) => ({ i, value }));
  const [first, last] = [data[0]!, data[data.length - 1]!];
  const summary =
    t('common:chart.trendBare', { from: wholeEur(first), to: wholeEur(last) }) +
    (first > 0
      ? t('common:chart.change', { change: formatPct(((last - first) / first) * 100) })
      : '');
  return (
    <>
      <ResponsiveContainer width="100%" height="100%" className="pointer-events-none">
        <LineChart
          aria-label={t('positions.trendOf', { name })}
          aria-describedby={id}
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
      <span id={id} className="sr-only">
        {say(`${summary}.`)}
      </span>
    </>
  );
}
