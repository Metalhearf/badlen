import type { DefaultTooltipContentProps } from 'recharts';
import { Row, TooltipShell } from './analytics/chartKit';

/**
 * The hover bubble of every chart that hands Recharts plain series. Recharts' own paints
 * each amount with `color: entry.color`, the series' hue, or a literal `#000` on a
 * per-`<Cell>` chart (black on a dark card); `contentStyle` only styles the wrapper. So the
 * series colour goes on the dot and the words take theme ink (`chartTooltip.test.ts`).
 *
 * A drop-in for `contentStyle`, reading only props Recharts already passes to `content`.
 * Formatters write amounts plainly: `TooltipCard` hides them under privacy.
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

  // `flatMap`: a hidden entry or an empty formatter answer is dropped, as Recharts does.
  const rows = payload.flatMap((entry, index) => {
    if (!entry || entry.type === 'none') return [];
    const format = entry.formatter ?? formatter;
    const formatted = format?.(entry.value, entry.name, entry, index, payload);
    if (format && formatted == null) return [];
    // `[value, name]`, or a value alone with the series' own name.
    const [value, name] = Array.isArray(formatted)
      ? formatted
      : [(formatted ?? entry.value) as React.ReactNode, entry.name];
    return [
      <Row
        key={`${entry.dataKey ?? entry.name ?? index}`}
        // Neutral where the series declares no colour: Recharts keeps no per-cell colour
        // in the payload, and a wrong swatch would be worse.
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
  // A date, a year, a month; absent on a pie, where the shell draws the rows alone.
  const title = labelFormatter && label != null ? labelFormatter(label, payload) : label;
  return (
    <TooltipShell title={title} typedInPage={typedInPage}>
      {rows}
    </TooltipShell>
  );
}
