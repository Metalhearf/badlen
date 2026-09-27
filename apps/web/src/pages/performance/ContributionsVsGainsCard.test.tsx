import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { stubElementRect } from '../../test/rect';
import { installLocalStorage } from '../../test/localStorage';
import type { PerformanceAnnual } from '../../lib/portfolioPerformance';

installLocalStorage();
stubElementRect(800, 300);

const { ContributionsVsGainsCard } = await import('./ContributionsVsGainsCard');

function year(y: number, apports: number, gainEur: number): PerformanceAnnual {
  return { year: y, start: 1000, end: 1000, perfPct: 0, gainEur, apports };
}

/** Every `var(--token)` a string names. */
function tokens(text: string): string[] {
  return [...text.matchAll(/var\(--[a-z0-9-]+\)/g)].map((m) => m[0]);
}

/** What the bars are painted with, patterns resolved to the tokens they tile. */
function chartFills(root: HTMLElement): Set<string> {
  const out = new Set<string>();
  for (const rect of root.querySelectorAll('pattern rect'))
    for (const token of tokens(rect.getAttribute('fill') ?? '')) out.add(token);
  for (const bar of root.querySelectorAll('.recharts-bar-rectangle path'))
    for (const token of tokens(bar.getAttribute('fill') ?? '')) out.add(token);
  return out;
}

/** The swatch of each legend entry, in order. */
function swatches(root: HTMLElement): string[] {
  return [...root.querySelectorAll('ul li > span:first-child')].map(
    (s) => s.getAttribute('style') ?? '',
  );
}

function barFills(root: HTMLElement, series: 0 | 1): string[] {
  const bar = [...root.querySelectorAll('.recharts-bar')][series];
  if (bar === undefined) throw new Error(`no bar series ${series}`);
  return [...bar.querySelectorAll('.recharts-bar-rectangle path')].map(
    (p) => p.getAttribute('fill') ?? '',
  );
}

/**
 * The card has to tell four things apart (paid in, taken out, gained, lost) and owns
 * two hues. What is held here is the rule that makes that possible: the hue answers which
 * series, the hatch answers which direction, and the legend shows the very fills the bars
 * carry.
 */
describe('ContributionsVsGainsCard: four states, two hues', () => {
  afterEach(cleanup);

  const mixed = [
    year(2013, 7000, 900),
    year(2014, -1200, 400),
    year(2018, -6500, -1100),
    year(2022, 21000, -1100),
  ];

  it('draws a withdrawal differently from a deposit, and a loss from a gain', () => {
    const { container } = render(<ContributionsVsGainsCard annual={mixed} />);
    const [deposit2013, withdrawal2014, withdrawal2018, deposit2022] = barFills(container, 0);
    expect(deposit2013).toBe(deposit2022);
    expect(withdrawal2014).toBe(withdrawal2018);
    expect(deposit2013).not.toBe(withdrawal2014);

    const [gain2013, gain2014, loss2018, loss2022] = barFills(container, 1);
    expect(gain2013).toBe(gain2014);
    expect(loss2018).toBe(loss2022);
    expect(gain2013).not.toBe(loss2018);

    // Four fills, four different ones: a contribution never borrows the market's hue.
    expect(new Set([deposit2013, withdrawal2014, gain2013, loss2018]).size).toBe(4);
  });

  it('keeps the withdrawal cue out of the hue', () => {
    const { container } = render(<ContributionsVsGainsCard annual={mixed} />);
    const patterns = container.querySelectorAll('pattern');
    const grounds = [...patterns].map((p) => p.querySelector('rect')?.getAttribute('fill'));
    // The hatch that marks money leaving is tiled over the contributions' own neutral
    // hue: red would read as a loss, which a withdrawal is not.
    expect(grounds).toContain('var(--c-other)');
    expect(grounds).not.toContain('var(--positive)');
  });

  it('names no colour the chart does not use', () => {
    const { container } = render(<ContributionsVsGainsCard annual={mixed} />);
    const drawn = chartFills(container);
    expect(drawn.size).toBeGreaterThan(0);
    for (const swatch of swatches(container))
      for (const token of tokens(swatch))
        // `--surface` is the stripe between the hatch's own, and the card's ground.
        if (token !== 'var(--surface)') expect([...drawn]).toContain(token);
  });

  it('announces only the fills the years on screen carry', () => {
    const onlyDeposits = [year(2013, 7000, 900), year(2014, 5000, 400)];
    const { container } = render(<ContributionsVsGainsCard annual={onlyDeposits} />);
    expect(swatches(container)).toHaveLength(2);

    cleanup();
    const { container: four } = render(<ContributionsVsGainsCard annual={mixed} />);
    expect(swatches(four)).toHaveLength(4);
  });
});
