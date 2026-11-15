import { cloneElement, useId, type ComponentProps, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { ResponsiveContainer } from 'recharts';
import { chartSummary, chartTable, type ChartData } from '../lib/chartData';
import { useSpokenAmounts } from '../lib/privacy';
import { useInGhost } from './ghost/GhostPage';

/**
 * The box every chart of the app is drawn in: a plain `<div>` that owns the height, and a
 * responsive container that fills it.
 *
 * recharts measures its parent, so the height has to come from an element it does not
 * draw; that is what the `<div>` is for, and why the class is a prop. The child stays the
 * real chart element, because recharts clones it to inject the measured width and height.
 *
 * recharts draws its `<svg>` with `tabindex="0"` and `role="application"`, so a screen
 * reader announces the name and never the contents. `name` therefore travels as
 * `aria-label`, not as recharts' `title` prop, which renders an `<svg><title>` the browser
 * reads as a native tooltip and the page then says twice. A chart hidden from assistive
 * technology takes `tabIndex={-1}` and no name instead, so the tab does not land on a
 * picture that announces nothing; the type enforces one or the other.
 *
 * A named chart also hands over `data`, what it plots, which a screen reader gets as a
 * sentence (also the chart's description, for whoever tabs onto it) and a hidden table.
 * The `<svg>` stays a named tab stop because its arrow keys move the hover bubble, and
 * `role="application"` already keeps its drawing out of the reading. `typedInPage` is
 * `TooltipCard`'s: a calculator's figures are not masked by the privacy switch.
 *
 * In a skeleton (`ghost/GhostPage.tsx`) the page renders a second time and recharts is
 * nearly all of that bill, enough on a modest phone to put the skeleton on screen after
 * the data. The condition lives here, where every chart passes, and the height still comes
 * from the caller's class, so the skeleton keeps the geometry and encodes no layout.
 */
type ChartBox = ComponentProps<'div'> & { children: ReactElement };

/**
 * How long a box has to hold still before the chart in it is drawn again, in ms.
 *
 * A gesture that changes a chart's width changes it once an animation frame, and recharts
 * rebuilds the whole drawing each time: the wealth curve is 366 points over 14 paths,
 * measured at 51,6 ms on this machine. recharts throttles trailing, so the chart still
 * follows the gesture and the last width always lands. 100 ms is the delay a direct
 * manipulation carries without reading as lag; the box itself resizes on the frame it was
 * asked.
 */
const REDRAW_SETTLE_MS = 100;

export function ChartFrame({
  children,
  name,
  data,
  typedInPage,
  ...box
}: ChartBox &
  (
    | { name: string; data: ChartData; typedInPage?: boolean }
    | { name?: never; data?: never; typedInPage?: never; 'aria-hidden': true }
  )) {
  const inGhost = useInGhost();
  const id = useId();
  if (inGhost) return <div {...box} data-ghost-block />;
  const chart = children as ReactElement<{
    tabIndex?: number;
    'aria-label'?: string;
    'aria-describedby'?: string;
  }>;
  return (
    <div {...box}>
      <ResponsiveContainer width="100%" height="100%" debounce={REDRAW_SETTLE_MS}>
        {data
          ? cloneElement(chart, { 'aria-label': name, 'aria-describedby': id })
          : cloneElement(chart, { tabIndex: -1 })}
      </ResponsiveContainer>
      {data && <ChartText id={id} name={name} data={data} typedInPage={typedInPage} />}
    </div>
  );
}

function ChartText({
  id,
  name,
  data,
  typedInPage,
}: {
  id: string;
  name: string;
  data: ChartData;
  typedInPage?: boolean;
}) {
  const { t } = useTranslation();
  const say = useSpokenAmounts(typedInPage);
  const { head, rows } = chartTable(t, data);
  return (
    <div className="sr-only">
      <p id={id}>{say(chartSummary(t, data))}</p>
      <table>
        <caption>{t('chart.caption', { name })}</caption>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, ...cells], r) => (
            <tr key={r}>
              <th scope="row">{label}</th>
              {cells.map((c, i) => (
                <td key={i}>{say(c)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
