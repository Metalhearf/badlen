import type { DefaultTooltipContentProps } from 'recharts';
import { Row, TooltipShell } from './analytics/chartKit';

/**
 * The hover bubble of every chart that hands Recharts one or more plain series.
 *
 * It exists because Recharts' own bubble decides the colour of its text from the
 * series: `DefaultTooltipContent` writes each item with `color: entry.color`, and
 * `entry.color` is the `stroke` of a line or area and the `fill` of a bar. So the
 * amount was painted in the hue of the thing being measured, and the twenty-four
 * palettes were never consulted: `--c-bonds` on `--surface` is 2.08:1 in ayu light,
 * against the 4.5:1 a figure owes a reader (WCAG 1.4.3). Worse where the series
 * declares no colour of its own -- bars coloured per `<Cell>`, a pie whose slices
 * are `<Cell>`s -- because Recharts then falls back to a literal `#000`: 1.08:1 to
 * 1.90:1 on the twelve dark appearances, which is a black amount on a black card.
 * That is what was read on « Frais payés par an » in tokyo-night dark.
 *
 * `contentStyle` cannot repair it. It styles the wrapper, and the colour that hides
 * the amount is an inline style on the item inside it, so `color: var(--ink)` there
 * reaches the date at the top of the bubble and nothing under it.
 *
 * So the series colour goes where a colour says something and costs no legibility --
 * the dot -- and the words take theme ink: `--ink-soft` for the name, `--ink` for the
 * figure, both over 4.5:1 on all twenty-four (5.14 and 5.61 at their worst).
 * `chartTooltip.test.ts` measures that and refuses a chart that goes back to
 * Recharts' own element.
 *
 * The drawing is `TooltipShell` and `Row`, which is to say the one this app already
 * drew by hand in a dozen tooltips of its own -- the allocation blocks, the stacked
 * curve, the drawdowns, the calculators. A thirteenth variant would have been one
 * more bubble to keep in step; this is the twelve of them, offered to the rest.
 *
 * A drop-in for `contentStyle`: every prop it reads is one Recharts already passes
 * down to a `content` element, so a chart adopts it by swapping the prop and keeps
 * its own `formatter` and `labelFormatter` untouched.
 *
 * A formatter here writes amounts plainly and never asks about the privacy switch:
 * `TooltipCard`, under `TooltipShell`, is what hides them. `typedInPage` travels to it
 * and is documented there.
 */
type ChartTooltipProps = Pick<
  DefaultTooltipContentProps,
  'payload' | 'label' | 'formatter' | 'labelFormatter'
> & { active?: boolean; typedInPage?: boolean };

export function ChartTooltip({
  active,
  payload,
  label,
  formatter,
  labelFormatter,
  typedInPage,
}: ChartTooltipProps) {
  if (!active || !payload?.length) return null;

  // `flatMap` and not `map`: an entry the chart hides, or one whose formatter answers
  // nothing, is dropped rather than drawn empty. Recharts' own content does the same,
  // and a chart swapping one for the other may not gain a blank line.
  const rows = payload.flatMap((entry, index) => {
    if (!entry || entry.type === 'none') return [];
    const format = entry.formatter ?? formatter;
    const formatted = format?.(entry.value, entry.name, entry, index, payload);
    if (format && formatted == null) return [];
    // A formatter answers either `[value, name]` or a value alone, in which case the
    // name is the series' own -- which is the `dataKey` when nothing named it.
    const [value, name] = Array.isArray(formatted)
      ? formatted
      : [(formatted ?? entry.value) as React.ReactNode, entry.name];
    return [
      <Row
        key={`${entry.dataKey ?? entry.name ?? index}`}
        // Faint and neutral where the series declares no colour, which is what a chart
        // painting itself `<Cell>` by `<Cell>` does: recharts keeps no per-cell colour
        // in the hovered payload, and inventing the wrong swatch would be worse than a
        // plain marker beside a name that already says which series this is.
        color={entry.color ?? 'var(--ink-faint)'}
        label={String(name ?? '')}
        value={
          <>
            {value}
            {entry.unit}
          </>
        }
      />,
    ];
  });

  if (rows.length === 0) return null;
  // The label is what the hovered band is: a date, a year, a month. Absent on a chart
  // hovered slice by slice rather than column by column (a pie has no shared label),
  // and the shell then draws the rows alone rather than an empty first line.
  const title = labelFormatter && label != null ? labelFormatter(label, payload) : label;
  return (
    <TooltipShell title={title} typedInPage={typedInPage}>
      {rows}
    </TooltipShell>
  );
}
