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
 * than recharts' `title` prop, which renders an `<svg><title>` -- the browser's native
 * tooltip, beside the tooltip the chart already draws, and a text node the page then says
 * twice.
 *
 * A chart the caller hides from assistive technology gets `tabIndex={-1}` and asks for no
 * name instead: otherwise the tab lands on a picture the screen reader has been told does
 * not exist, announces nothing, and has to be tabbed out of again. The type says exactly
 * that -- a name, or `aria-hidden` -- so the compiler is the guard.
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
      <ResponsiveContainer width="100%" height="100%">
        {hidden
          ? cloneElement(chart, { tabIndex: -1 })
          : cloneElement(chart, { 'aria-label': name })}
      </ResponsiveContainer>
    </div>
  );
}
