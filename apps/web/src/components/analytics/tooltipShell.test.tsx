import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Row, TooltipShell } from './chartKit';

/**
 * The head of a hover bubble, where the bubble has a total of its own.
 *
 * It was 2 lines: the day, then a row naming the whole and its amount, which a reader
 * comparing a hover with the card above it read as a series like the ones under it. The
 * day and the total share one line now, the day left and the figure right.
 *
 * A bubble that totals nothing keeps the day alone, and that is the half worth holding:
 * every chart `ChartTooltip` draws has a first row that is one series among several, or
 * the only one, and a head there would promise a sum the rows do not make.
 */
describe('a hover bubble with a total', () => {
  const rows = <Row color="var(--c-cash)" label="Liquidités" value="8 798,78 €" />;

  it('draws the day and the total on one line', () => {
    render(
      <TooltipShell title="01 avr. 2018" total={{ label: 'Patrimoine net', value: '46 120,06 €' }}>
        {rows}
      </TooltipShell>,
    );
    const head = screen.getByText('01 avr. 2018').closest('div')!;
    expect(head.textContent).toBe('01 avr. 2018Patrimoine net46 120,06 €');
    expect(head.className).toContain('flex-wrap');
  });

  it('leaves the day its own line where nothing in the bubble is a total', () => {
    render(<TooltipShell title="01 avr. 2018">{rows}</TooltipShell>);
    expect(screen.getByText('01 avr. 2018').closest('div')!.textContent).toBe('01 avr. 2018');
  });
});
