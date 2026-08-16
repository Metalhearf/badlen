import { cloneElement, type ComponentProps, type ReactElement } from 'react';
import { ResponsiveContainer } from 'recharts';

/**
 * The box every chart of the app is drawn in: a plain `<div>` that owns the height,
 * and a responsive container that fills it.
 *
 * recharts measures its parent, so the height has to come from an element it does not
 * draw; that is the whole reason for the `<div>`, and why the class is a prop rather
 * than a value chosen here (`h-36` to `h-96`, some of them responsive). Everything
 * else a caller wrote on that `<div>` still travels: `aria-hidden` for a chart that
 * only repeats what the text beside it already says, `bg-surface` and `min-w-` for a
 * diagram inside a horizontal scroller, a `ref` for the one that is photographed.
 *
 * The child stays the real chart element: recharts clones it to inject the measured
 * width and height, so it must be the `<AreaChart>` itself, never a wrapper of ours.
 * Charts whose container is not a lone child of its box (a ternary that shows an empty
 * state instead, a container asked for a pixel height with no box at all) are left as
 * they were written.
 *
 * ## Why `aria-hidden` also takes the chart out of the tab order
 *
 * recharts draws its `<svg>` with `tabindex="0"` and `role="application"`, its keyboard
 * layer being on by default. On a chart the caller has hidden from assistive technology
 * that is a contradiction the reader pays for: the tab lands on a picture the screen
 * reader has been told does not exist, so it announces nothing at all, and the same
 * `Tab` has to be pressed again to leave. Measured on the account distribution ring,
 * the one chart of the app in that case, by `tools/a11y.mjs`.
 *
 * So the two travel together: hiding the box hands the chart `tabIndex={-1}`, which
 * recharts honours over its own default. It says nothing about the charts that are not
 * hidden — those are read, and owe a name rather than a way out.
 */
export function ChartFrame({
  children,
  ...box
}: ComponentProps<'div'> & { children: ReactElement }) {
  const hidden = box['aria-hidden'] !== undefined && box['aria-hidden'] !== false;
  return (
    <div {...box}>
      <ResponsiveContainer width="100%" height="100%">
        {hidden
          ? cloneElement(children as ReactElement<{ tabIndex?: number }>, { tabIndex: -1 })
          : children}
      </ResponsiveContainer>
    </div>
  );
}
