import { cloneElement, type ComponentProps, type ReactElement } from 'react';
import { ResponsiveContainer } from 'recharts';
import { useInGhost } from './ghost/GhostPage';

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
 * ## Why every chart owes a name, and a hidden one owes a way out instead
 *
 * recharts draws its `<svg>` with `tabindex="0"` and `role="application"`, its keyboard
 * layer being on by default. Both halves of that have to be paid for.
 *
 * A tab lands on the chart, and `application` tells a screen reader to stop reading and
 * hand every key to the picture: what it announces is its name, never its contents. With
 * no name it announces nothing, and the twenty-five charts of this app were nameless.
 * So `name` is required, and it is handed to the chart as `aria-label`, which recharts
 * puts on the `<svg>` it draws.
 *
 * Not as recharts' own `title` prop, which would be the obvious spelling: that renders an
 * `<svg><title>`, and a `<title>` is also the browser's native tooltip, so every chart
 * would grow a grey bubble on hover beside the tooltip it already draws. It is a text node
 * as well, which is a word the page now says twice to anything reading the DOM. Chrome
 * gives the same accessible name for either, verified in the browser rather than assumed.
 *
 * On a chart the caller has hidden from assistive technology the same tab stop is a
 * contradiction the reader pays for: the tab lands on a picture the screen reader has
 * been told does not exist, so it announces nothing at all, and the same `Tab` has to be
 * pressed again to leave. Measured on the account distribution ring, the one chart of the
 * app in that case, by `tools/a11y.mjs`. Hiding the box therefore hands the chart
 * `tabIndex={-1}`, which recharts honours over its own default, and asks for no name: a
 * name nobody is given is not one.
 *
 * The type says exactly that: a name, or `aria-hidden`, and the compiler is the guard —
 * a future chart cannot be added nameless, which is how the twenty-five got there.
 *
 * ## The one thing this box knows about loading skeletons
 *
 * A skeleton (`ghost/GhostPage.tsx`) is the real page rendered a second time, so it pays
 * for that page a second time, and recharts is nearly all of the bill: rendering
 * `/positions` in skeleton form costs 152 ms against 5,5 ms for a drawn placeholder, and
 * four times that on a modest phone, which would put the skeleton on screen after the
 * data on a fast network. Twenty-one files draw their charts through this box, so a
 * condition here is the whole of the fix, and the height still comes from the caller's
 * class: the skeleton keeps the geometry of the chart and draws none of it.
 *
 * It encodes no layout, which is the line that matters. This is the only component of
 * the app that knows skeletons exist.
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
