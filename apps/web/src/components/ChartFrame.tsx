import type { ComponentProps, ReactElement } from 'react';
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
 */
export function ChartFrame({
  children,
  ...box
}: ComponentProps<'div'> & { children: ReactElement }) {
  return (
    <div {...box}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}
