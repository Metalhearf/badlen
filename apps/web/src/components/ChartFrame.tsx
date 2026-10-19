import { cloneElement, type ComponentProps, type ReactElement } from 'react';
import { ResponsiveContainer } from 'recharts';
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
  ...box
}: ChartBox & ({ name: string } | { name?: never; 'aria-hidden': true })) {
  const inGhost = useInGhost();
  const hidden = box['aria-hidden'] !== undefined && box['aria-hidden'] !== false;
  if (inGhost) return <div {...box} data-ghost-block />;
  const chart = children as ReactElement<{ tabIndex?: number; 'aria-label'?: string }>;
  return (
    <div {...box}>
      <ResponsiveContainer width="100%" height="100%" debounce={REDRAW_SETTLE_MS}>
        {hidden
          ? cloneElement(chart, { tabIndex: -1 })
          : cloneElement(chart, { 'aria-label': name })}
      </ResponsiveContainer>
    </div>
  );
}
