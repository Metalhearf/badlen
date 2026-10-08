import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';
import { stubElementRect } from '../test/rect';

/**
 * What the « Patrimoine net / Patrimoine brut » selector does to the drawing.
 *
 * It did nothing anyone could see. Every point really did change with it, and the axis was
 * computed from those very points: the net reading lowered the whole series by the debts,
 * the frame followed it down, and the curve came back at the same place with the same
 * shape. Only the graduations and the headline figure moved, and neither is where a reader
 * is looking; on a portfolio whose debts are a few per cent of the whole there was not even
 * a change of shape to catch the eye. The control read as broken.
 *
 * So the frame is what is held here, and not the figures. The series below carries a debt
 * that never moves, which is the shape that hid the defect best: the two readings are then
 * one curve translated, and framed each on itself they were drawn to the very same pixel.
 *
 * recharts draws nothing into a box jsdom gives no width, so the card is given one
 * (`stubElementRect`) and what is asserted is the path it produced. The graduations
 * themselves cannot be read back that way, a stubbed box makes every label as wide as the
 * chart and recharts drops all but one of them as overlapping, so the axis is measured
 * where it is decided instead, on `eurAxis`, at the bottom of this file.
 */

installLocalStorage();

const { NetWorthChartCard } = await import('./NetWorthChartCard');
const { eurAxis } = await import('../lib/chart');
const { PREF_LANG_KEY } = await import('../lib/preferences');
const i18n = (await import('../i18n')).default;

stubElementRect(640, 288);

/** Half a year of a wealth that grew by 12 000 €, under a 10 000 € loan that never moved. */
const SERIES = [
  { date: '2026-01-01', value: 220000, altValue: 230000, incomplete: false },
  { date: '2026-04-01', value: 226000, altValue: 236000, incomplete: false },
  { date: '2026-07-01', value: 232000, altValue: 242000, incomplete: false },
];

/** The same three days read the other way round: what the gross side hands the card. */
const flip = (points: typeof SERIES) =>
  points.map((p) => ({ ...p, value: p.altValue, altValue: p.value }));

function card(mode: 'net' | 'gross', points = SERIES) {
  return (
    <NetWorthChartCard
      mode={mode}
      onModeChange={() => {}}
      netWorthValue={mode === 'net' ? '232000' : '242000'}
      changeAbs={12000}
      changePct={5.45}
      window="1y"
      chartData={mode === 'net' ? points : flip(points)}
      gradientId="t"
      chartHeightClass="h-72"
    />
  );
}

/**
 * The faint companion curve, told from the outage overlay beside it by the dash the
 * overlay is drawn with: both are plain recharts lines, and the overlay is in the markup
 * at every point, with an empty path on a history that has nothing to confess.
 */
const companion = () =>
  document.querySelector('path.recharts-line-curve:not([stroke-dasharray])')?.getAttribute('d') ??
  '';

/**
 * The two curves the card drew, as the `d` a browser would paint: the chosen reading, and
 * the faint one laid over it. The card is torn down afterwards, so two readings can be
 * compared without either of them being on screen at the time.
 */
function drawn(mode: 'net' | 'gross') {
  render(card(mode));
  const path = document.querySelector('path.recharts-area-curve');
  expect(path, 'the chart drew no curve').toBeTruthy();
  const chosen = path!.getAttribute('d') ?? '';
  const read = { chosen, other: companion(), plot: Number(path!.getAttribute('height')) };
  cleanup();
  return read;
}

/** Where a drawn path starts, down the plot: the first point of the first drawn day. */
const firstY = (d: string) => Number(/^M[\d.]+,([\d.]+)/.exec(d)?.[1]);

describe('NetWorthChartCard: switching between the two readings', () => {
  beforeAll(async () => {
    localStorage.setItem(PREF_LANG_KEY, 'fr');
    await i18n.changeLanguage('fr');
  });
  afterEach(cleanup);

  /**
   * The regression itself, and measured rather than merely different: the debts are
   * 10 000 € of a 22 000 € frame, so pressing the selector has to carry the curve about
   * 45 % of the plot's height. Framed each on its own values the two paths were not
   * byte-identical either, recharts rounds a domain out to its own graduations and rounded
   * these two differently, but the whole of that was 12 % and read as the same drawing.
   */
  it('moves the curve by a distance a reader can see', () => {
    const net = drawn('net');
    const gross = drawn('gross');
    const move = (firstY(net.chosen) - firstY(gross.chosen)) / net.plot;
    expect(move).toBeGreaterThan(0.35);
    expect(move).toBeLessThan(0.55);
  });

  /**
   * And moves it by the debts, which is the whole point: the gross reading is drawn at the
   * same height whichever of the two the reader is on, so the two cards are one picture
   * with the bold and the faint swapped. Two frames would have put it in two places.
   */
  it('draws each reading at one height, under either choice', () => {
    const net = drawn('net');
    const gross = drawn('gross');
    expect(gross.chosen).toBe(net.other);
    expect(net.chosen).toBe(gross.other);
  });

  it('names the unchosen reading under the drawing', () => {
    render(card('net'));
    expect(
      screen.getByText(
        /^Patrimoine brut\s: l'écart avec la courbe est le montant de vos dettes\.$/,
      ),
    ).toBeTruthy();
    cleanup();
    render(card('gross'));
    expect(
      screen.getByText(/^Patrimoine net\s: l'écart avec la courbe est le montant de vos dettes\.$/),
    ).toBeTruthy();
  });

  /**
   * A reader who owes nothing: the two readings are one figure, so there is no second curve
   * to draw and no gap to name. A legend row about a gap nobody can see would teach them to
   * stop reading the legend.
   */
  it('draws nothing extra where the reader owes nothing', () => {
    render(
      card(
        'net',
        SERIES.map((p) => ({ ...p, altValue: p.value })),
      ),
    );
    expect(companion()).toBe('');
    expect(screen.queryByText(/l'écart avec la courbe/)).toBeNull();
  });
});

/**
 * The frame is deliberately not anchored at zero, because an axis a few hundred euros tall
 * on a six-figure wealth draws the same compact graduation twice; `eurAxis` is what notices
 * and falls back to full amounts in a wider gutter. Widening the frame to hold both
 * readings must not bring that duplicate back.
 *
 * It cannot, and this says why in figures: the ceiling is the gross reading under either
 * choice, so widening only ever lowers the floor, and a taller frame is one compact
 * notation resolves more easily rather than less. A week is where the axis is tightest, so
 * that is where it is measured, and it comes out the other way round from the worry — the
 * week's own 300 € of height had already cost compact notation its resolution and bought a
 * 68 px gutter of full amounts; over the two readings the frame is 10 300 € tall and the
 * compact graduations come back in 48 px.
 */
describe('NetWorthChartCard: the frame on a window where almost nothing moved', () => {
  /** Eight days of a wealth that moved by 300 € under the same unchanging 10 000 € loan. */
  const WEEK: [number, number] = [231700, 232000];
  const UNION: [number, number] = [231700, 242000];
  const plain = { axis: (formatted: string) => formatted };
  /** The five graduations recharts' own default `tickCount` spreads over a frame. */
  const ticks = (span: [number, number]) =>
    [0, 1, 2, 3, 4].map((i) =>
      eurAxis(plain, 48, span).tickFormatter(span[0] + ((span[1] - span[0]) * i) / 4),
    );

  beforeAll(async () => {
    localStorage.setItem(PREF_LANG_KEY, 'fr');
    await i18n.changeLanguage('fr');
  });

  it('tells the graduations of the week apart, as it already did', () => {
    const labels = ticks(WEEK);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('tells them apart over the two readings together, in no wider a gutter', () => {
    const labels = ticks(UNION);
    expect(new Set(labels).size).toBe(labels.length);
    expect(eurAxis(plain, 48, UNION).width).toBeLessThanOrEqual(eurAxis(plain, 48, WEEK).width);
  });
});
