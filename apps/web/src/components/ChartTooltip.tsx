import type { DefaultTooltipContentProps } from 'recharts';
import { Row, TooltipShell } from './analytics/chartKit';

/**
 * The hover bubble of every chart that hands Recharts one or more plain series.
 *
 * It exists because Recharts' own bubble paints each item with `color: entry.color`, the
 * stroke of a line or the fill of a bar, so the amount takes the hue of the thing being
 * measured and no palette is ever consulted. Where the series declares no colour -- bars or
 * slices coloured per `<Cell>` -- Recharts falls back to a literal `#000`, which on a dark
 * appearance is a black amount on a black card.
 *
 * `contentStyle` cannot repair it: it styles the wrapper, and the colour that hides the
 * amount is an inline style on the item inside it.
 *
 * So the series colour goes on the dot, where it says something and costs no legibility,
 * and the words take theme ink. `chartTooltip.test.ts` measures that and refuses a chart
 * that goes back to Recharts' own element.
 *
 * A drop-in for `contentStyle`: every prop it reads is one Recharts already passes to a
 * `content` element, so a chart adopts it by swapping the prop and keeps its own
 * `formatter` and `labelFormatter`.
 *
 * A formatter here writes amounts plainly and never asks about the privacy switch:
 * `TooltipCard` is what hides them.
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
