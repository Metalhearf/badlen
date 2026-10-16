import { cloneElement, type ComponentProps, type ReactElement } from 'react';
import { ResponsiveContainer } from 'recharts';
import { useInGhost } from './ghost/GhostPage';

/**
 * The box every chart of the app is drawn in: a plain `<div>` that owns the height, and a
 * responsive container that fills it.
 *
 * recharts measures its parent, so the height has to come from an element it does not
 * draw; that is the whole reason for the `<div>`, and why the class is a prop. The child
 * stays the real chart element, because recharts clones it to inject the measured width
 * and height, so it must be the `<AreaChart>` itself and never a wrapper of ours.
 *
 * ## A name, or a way out
 *
 * recharts draws its `<svg>` with `tabindex="0"` and `role="application"`, which tells a
 * screen reader to stop reading and hand every key to the picture: what it announces is
 * the name, never the contents. So `name` is required, and travels as `aria-label` rather
 * than recharts' `title` prop, which renders an `<svg><title>`, the browser's native
 * tooltip, beside the tooltip the chart already draws, and a text node the page then says
 * twice.
 *
 * A chart the caller hides from assistive technology gets `tabIndex={-1}` and asks for no
 * name instead: otherwise the tab lands on a picture the screen reader has been told does
 * not exist, announces nothing, and has to be tabbed out of again. The type says exactly
 * that, a name, or `aria-hidden`, so the compiler is the guard.
 *
 * ## Skeletons
 *
 * A skeleton (`ghost/GhostPage.tsx`) is the real page rendered a second time, and recharts
 * is nearly all of that bill, enough on a modest phone to put the skeleton on screen after
 * the data. The condition lives here, where every chart passes, and the height still comes
 * from the caller's class: the skeleton keeps the geometry of the chart and draws none of
 * it. It encodes no layout, which is the line that matters.
 */
type ChartBox = ComponentProps<'div'> & { children: ReactElement };

/**
 * How long a box has to hold still before the chart in it is drawn again, in ms.
 *
 * A gesture that changes a chart's width changes it once an animation frame: dragging the
 * overview's rule, resizing the window, folding the sidebar. recharts rebuilds the whole
 * drawing for each of those, and the wealth curve is 366 points over 14 paths, measured at
 * 51,6 ms on this machine. 60 of those a second is a main thread with nothing left for the
 * panel following the pointer, and no reader reads a frame that is replaced 16 ms later.
 *
 * recharts throttles trailing, so the chart still follows the gesture, at 10 redraws a
 * second rather than as many as the thread can serve, and the last width always lands. 100
 * ms because that is the delay a direct manipulation can carry without reading as lag, and
 * the only thing deferred is the redraw: the box itself resizes on the frame it was asked.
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
