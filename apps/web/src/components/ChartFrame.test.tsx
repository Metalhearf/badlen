import type { ReactElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { AreaChart, Area, ResponsiveContainer } from 'recharts';
import { ChartFrame } from './ChartFrame';
import { partsData, seriesData } from '../lib/chartData';
import { formatEur } from '../lib/format';
import { adoptServerPreferences } from '../lib/preferences';
import { PrivacyProvider } from '../lib/privacy';
import '../i18n';

const data = seriesData([{ x: 1, value: 10 }], { name: 'x', label: String }, [
  { name: 'value', value: (r) => r.value, format: String },
]);

const chart = (
  <AreaChart data={[{ x: 1, value: 10 }]} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
    <Area dataKey="value" />
  </AreaChart>
);

afterEach(cleanup);

/**
 * The element `ChartFrame` returns, obtained from inside a render.
 *
 * Called rather than rendered, because jsdom measures a box of zero: `ResponsiveContainer`
 * draws no child at all here, so there is no `<svg>` in the document to ask about the two
 * props below, and the element it would have been handed is the only place they exist.
 * Called from inside a component and not at the top level, because `ChartFrame` reads a
 * context (`useInGhost`, so a skeleton mounts no chart), and a hook needs a render in
 * progress. The hooks belong to `Capture`; the context it reads is the default, which is
 * what every one of these assertions is about.
 */
function frameOf(props: Parameters<typeof ChartFrame>[0]): ReactElement {
  let out!: ReactElement;
  function Capture() {
    out = ChartFrame(props) as ReactElement;
    return null;
  }
  render(<Capture />);
  return out;
}

/**
 * The twenty-seven charts that go through <ChartFrame> would each otherwise write the box
 * and the container by hand. This holds the two spellings side by side and asserts they
 * render the same thing, so the shared frame stays a rewrite of the source and not a
 * change on the reader's screen.
 */
describe('ChartFrame', () => {
  it('renders what the hand-written box rendered', () => {
    const framed = render(
      <ChartFrame className="h-56" name="Patrimoine net" data={data}>
        {chart}
      </ChartFrame>,
    );
    const byHand = render(
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%" debounce={100}>
          {chart}
        </ResponsiveContainer>
      </div>,
    );
    expect(framed.container.firstElementChild!.firstElementChild!.outerHTML).toBe(
      byHand.container.firstElementChild!.innerHTML,
    );
  });

  it('passes the rest of the box through, as the aria-hidden ring needs', () => {
    const { container } = render(
      <ChartFrame aria-hidden className="h-full w-full">
        {chart}
      </ChartFrame>,
    );
    const box = container.firstElementChild!;
    expect(box.tagName).toBe('DIV');
    expect(box.getAttribute('aria-hidden')).toBe('true');
    expect(box.className).toBe('h-full w-full');
  });

  /**
   * The one decision the shared frame adds to what a hand-written box did: a chart is not
   * redrawn while its box is still being dragged or resized. Read off the element, as the
   * two below are, because jsdom measures a box of zero and no `<svg>` is ever drawn here.
   * What it buys is measured in a browser, not here.
   */
  it('makes a chart wait for its box to settle before redrawing', () => {
    const container = (frame: ReactElement) =>
      [(frame.props as { children: ReactElement }).children].flat()[0] as ReactElement;

    const shown = container(
      frameOf({ className: 'h-52', name: 'Patrimoine net', data, children: chart }),
    );
    const hidden = container(frameOf({ 'aria-hidden': true, className: 'h-52', children: chart }));

    expect((shown.props as { debounce?: number }).debounce).toBe(100);
    expect((hidden.props as { debounce?: number }).debounce).toBe(100);
  });

  /**
   * The chart element itself is what carries the answer, since recharts reads `tabIndex`
   * off the chart's props and puts it on the `<svg>` it draws.
   *
   * Read off the element rather than off the markup, and that is not a shortcut: jsdom
   * measures a box of zero, so `ResponsiveContainer` renders no child at all here (see
   * the stub above) and there is no `<svg>` in the document to ask. What the browser then
   * does with the prop is measured in the browser, by `tools/a11y.mjs`.
   */
  it('takes a hidden chart out of the tab order, and only a hidden one', () => {
    const chartOf = (frame: ReactElement) => {
      const box = [(frame.props as { children: ReactElement }).children].flat()[0] as ReactElement;
      return (box.props as { children: ReactElement }).children;
    };

    const hidden = chartOf(frameOf({ 'aria-hidden': true, className: 'h-52', children: chart }));
    const shown = chartOf(
      frameOf({ className: 'h-52', name: 'Patrimoine net', data, children: chart }),
    );

    expect((hidden.props as { tabIndex?: number }).tabIndex).toBe(-1);
    expect((shown.props as { tabIndex?: number }).tabIndex).toBeUndefined();
  });

  /**
   * The other half of the same rule. recharts puts `aria-label` on the `<svg>` it draws,
   * and that is the whole mechanism by which a chart announces anything; what the browser
   * then makes of it is measured in the browser, by `tools/a11y.mjs`. Here, as above, the
   * prop is read off the element, since jsdom draws no `<svg>` at all.
   *
   * A hidden chart is left untitled on purpose: it is not in the accessibility tree, so a
   * name would be one nobody is ever given.
   */
  it('gives the chart the name it was handed, and no name to a hidden one', () => {
    const chartOf = (frame: ReactElement) => {
      const box = [(frame.props as { children: ReactElement }).children].flat()[0] as ReactElement;
      return (box.props as { children: ReactElement }).children;
    };

    const shown = chartOf(
      frameOf({ className: 'h-52', name: 'Patrimoine net', data, children: chart }),
    );
    const hidden = chartOf(frameOf({ 'aria-hidden': true, className: 'h-52', children: chart }));

    expect((shown.props as { 'aria-label'?: string })['aria-label']).toBe('Patrimoine net');
    expect((hidden.props as { 'aria-label'?: string })['aria-label']).toBeUndefined();
  });
});

describe('what a screen reader gets from a chart', () => {
  const eur = (v: number) => formatEur(v, { decimals: 0 });
  const months = ['2025-01-31', '2025-02-28', '2025-03-31', '2025-04-30'];
  const wealth = seriesData(
    months.map((day, i) => ({ day, value: [220_000, 251_000, 230_000, 244_000][i] })),
    { name: 'Date', label: (r) => r.day, day: (r) => r.day },
    [{ name: 'Patrimoine', value: (r) => r.value, format: eur, relative: true }],
  );
  const read = (hidden: boolean, typedInPage?: boolean) => {
    adoptServerPreferences({ amountsHidden: hidden });
    render(
      <PrivacyProvider>
        <ChartFrame className="h-56" name="Patrimoine net" data={wealth} typedInPage={typedInPage}>
          {chart}
        </ChartFrame>
      </PrivacyProvider>,
    );
    return screen.getByRole('table', { name: 'Patrimoine net, en chiffres' });
  };

  it('says the trend in one sentence, then lays every point out in a table', () => {
    const table = read(false);
    expect(table.previousElementSibling!.textContent).toBe(
      `De ${eur(220_000)} (2025-01-31) à ${eur(244_000)} (2025-04-30), soit +10,9\u202f%. ` +
        `Au plus haut\u202f: ${eur(251_000)} (2025-02-28).`,
    );
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Date', 'Patrimoine']);
    expect(within(table).getAllByRole('row')).toHaveLength(5);
    expect(
      within(table).getByRole('rowheader', { name: '2025-03-31' }).nextSibling!.textContent,
    ).toBe(eur(230_000));
  });

  it('keeps the hidden amounts hidden, in words, and leaves the percentage', () => {
    const table = read(true);
    const said = table.parentElement!.textContent!;
    expect(said).not.toContain(eur(244_000));
    expect(said).not.toContain('•');
    expect(said).toContain('montant masqué');
    expect(said).toContain('+10,9');
  });

  it("does not mask what a calculator's reader has just typed", () => {
    expect(read(true, true).parentElement!.textContent).toContain(eur(244_000));
  });

  it('names the parts of a whole by size', () => {
    render(
      <ChartFrame
        className="h-56"
        name="Dépenses"
        data={partsData(
          [
            { label: 'Loisirs', value: 100 },
            { label: 'Logement', value: 600 },
            { label: 'Courses', value: 300 },
            { label: 'Vide', value: 0 },
          ],
          ['Catégorie', 'Montant'],
          eur,
        )}
      >
        {chart}
      </ChartFrame>,
    );
    const table = screen.getByRole('table', { name: 'Dépenses, en chiffres' });
    expect(table.previousElementSibling!.textContent).toBe(
      `Total\u202f: ${eur(1000)}. En tête\u202f: Logement (60\u202f%), Courses (30\u202f%), Loisirs (10\u202f%).`,
    );
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((h) => h.textContent),
    ).toEqual(['Logement', 'Courses', 'Loisirs']);
  });

  it('thins a daily year to its month ends', () => {
    const days = Array.from({ length: 365 }, (_, i) =>
      new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10),
    );
    render(
      <ChartFrame
        className="h-56"
        name="Année"
        data={seriesData(days, { name: 'Date', label: (d) => d, day: (d) => d }, [
          { name: 'Valeur', value: () => 1, format: String },
        ])}
      >
        {chart}
      </ChartFrame>,
    );
    const heads = within(screen.getByRole('table')).getAllByRole('rowheader');
    expect(heads.map((h) => h.textContent)).toEqual([
      '2025-01-01',
      ...Array.from({ length: 12 }, (_, m) =>
        new Date(Date.UTC(2025, m + 1, 0)).toISOString().slice(0, 10),
      ),
    ]);
  });
});
