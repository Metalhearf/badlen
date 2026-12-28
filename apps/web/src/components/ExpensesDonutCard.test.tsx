import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { TimeWindow } from '@badlen/shared';
import { installLocalStorage } from '../test/localStorage';
import { stubElementRect } from '../test/rect';
import { overWindow, type Period } from '../lib/period';

installLocalStorage();
// jsdom lays nothing out and recharts draws no arc into a box of zero, so the cases
// that point at an arc need the ring to have been given a size.
stubElementRect(640, 224);

const { get } = await import('../test/doubles/api');

// recharts is heavy enough that a `lazy` boundary over it costs most of a test's
// budget; this component imports it directly, so the module is pulled in here before
// anything renders and the first render finds it warm.
await import('recharts');
const { ExpensesDonutCard } = await import('./ExpensesDonutCard');
const i18n = (await import('../i18n')).default;

interface Row {
  categoryId: string | null;
  seedKey?: string | null;
  name: string;
  total: string;
  count: number;
}

/**
 * Renders and settles, without spending a wall clock on it.
 *
 * Two ticks, and the second one is the point. react-query batches its notifications
 * through `setTimeout(cb, 0)`, but only reaches that call after several microtask
 * hops of its own, so a single tick races them: the timer this file registers can be
 * queued ahead of react-query's and fire while the card is still on its loading line.
 * Crossing one macrotask boundary drains every pending microtask, which is what puts
 * react-query's own timer on the queue; the second tick runs it. Bounded and
 * deterministic, and not a poll: nothing here waits for an assertion to come true.
 */
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  });

async function renderOver(period: Period, rows: Row[] = [], compact = false, maxRows?: number) {
  get.mockResolvedValue(rows);

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ExpensesDonutCard period={period} compact={compact} maxRows={maxRows} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await settle();
  return container;
}

const renderCard = (win: TimeWindow, rows: Row[] = []) => renderOver(overWindow(win), rows);

/**
 * The hover bubble of the arc at `index`, opened the way the pointer opens it.
 *
 * One `mouseEnter` on the sector and nothing else: a ring is not a plot read by
 * coordinates, recharts hangs the activation on each sector of its own, so there is no
 * pointer position to guess and no animation frame to wait for.
 */
async function arcBubble(container: HTMLElement, index: number): Promise<HTMLElement> {
  const sectors = container.querySelectorAll('.recharts-pie-sector');
  expect(sectors.length, 'the ring is drawn').toBeGreaterThan(index);
  await act(async () => {
    fireEvent.mouseEnter(sectors[index]!);
  });
  const bubble = container.querySelector('.recharts-tooltip-wrapper');
  expect(bubble?.textContent, 'the bubble is open and says something').toBeTruthy();
  return bubble as HTMLElement;
}

/** The legend row a name sits on, which is the element carrying the highlight. */
const legendRow = (name: string) => screen.getByTitle(name).closest('li')!;

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * This card lost its own period selector and follows the page's, which hands it two
 * windows it had never been asked to draw. Over 24 hours a breakdown is usually
 * nothing at all, and occasionally one purchase filling the ring, and neither may be
 * shown as a description of the reader's spending.
 */
describe("the expenses card, on the page's own window", () => {
  it('asks for an instant and not a day, so that 24h means twenty-four hours', async () => {
    await renderCard('24h');

    const asked = get.mock.calls[0]![0] as string;
    const from = decodeURIComponent(new URL(asked, 'http://x').searchParams.get('from')!);
    // A date-only bound would round a 24 hour window to somewhere between 0 and 24
    // hours wide, depending on the time of day it was read at.
    expect(from).toMatch(/T\d{2}:\d{2}/);
    const hours = (Date.now() - Date.parse(from)) / 3_600_000;
    expect(Math.round(hours)).toBe(24);
  });

  it('asks for no lower bound on the whole history', async () => {
    await renderCard('all');

    expect(get.mock.calls[0]![0]).toBe('/categories/summary');
  });

  /**
   * The card has no selector of its own and never will: it reads whatever period the page
   * above it is set to, and that can now be two days the reader typed. Both ends travel,
   * and the last day is inside the period, or a ring headed "12 mars – 4 août" would be
   * missing the whole of 4 August.
   */
  it('asks for both ends of a period given as two days, last day included', async () => {
    await renderOver({ kind: 'range', from: '2026-03-12', to: '2026-08-04' });

    const asked = new URL(get.mock.calls[0]![0] as string, 'http://x').searchParams;
    expect(asked.get('from')).toBe('2026-03-12T00:00:00.000Z');
    expect(asked.get('to')).toBe('2026-08-04T23:59:59.999Z');
  });

  it('names that period over the ring, in place of a window', async () => {
    await renderOver({ kind: 'range', from: '2026-03-12', to: '2026-08-04' });

    expect(screen.getByText('12 mars 2026 – 04 août 2026')).toBeTruthy();
  });

  it('says nothing happened rather than drawing an empty ring', async () => {
    await renderCard('7d');

    expect(screen.getByText(/aucune dépense sur cette période/i)).toBeTruthy();
    // Naming the window is what tells the reader the emptiness is that of a week.
    expect(screen.getByText('7 jours')).toBeTruthy();
  });

  it('refuses to let one operation pass for a habit', async () => {
    await renderCard('24h', [{ categoryId: 'home', name: 'Logement', total: '900.00', count: 1 }]);

    // The ring does say 100 %, because that is the arithmetic of the window. What
    // it may not do is leave that figure standing alone.
    expect(screen.getByText(/100/, { ignore: '.sr-only *' })).toBeTruthy();
    expect(screen.getByText(/pas vos habitudes/i)).toBeTruthy();
  });

  it('stops qualifying as soon as the window carries enough operations', async () => {
    await renderCard('1y', [
      { categoryId: 'home', name: 'Logement', total: '900.00', count: 4 },
      { categoryId: 'daily', name: 'Vie quotidienne', total: '300.00', count: 22 },
    ]);

    expect(screen.queryByText(/pas vos habitudes/i)).toBeNull();
    expect(screen.getByText(/1 an · 26 opérations/)).toBeTruthy();
  });
});

describe('the colour of a slice', () => {
  const swatch = (name: string) =>
    (legendRow(name).querySelector('[style*="background"]') as HTMLElement).style.background;

  it('follows its category and not its rank', async () => {
    await renderCard('1y', [
      { categoryId: 'home', seedKey: 'logement', name: 'Logement', total: '900.00', count: 9 },
      { categoryId: 'mine', seedKey: null, name: 'Cave à vin', total: '300.00', count: 9 },
    ]);
    const mine = swatch('Cave à vin');
    expect(swatch('Logement')).toBe('var(--c-spend-a)');
    cleanup();

    await renderCard('1m', [
      { categoryId: 'mine', seedKey: null, name: 'Cave à vin', total: '900.00', count: 9 },
      { categoryId: 'home', seedKey: 'logement', name: 'Logement', total: '300.00', count: 9 },
    ]);
    expect(swatch('Logement')).toBe('var(--c-spend-a)');
    expect(swatch('Cave à vin')).toBe(mine);
    expect(mine).toMatch(/^var\(--c-spend-[a-h]\)$/);
  });
});

describe('each slice of the expenses card, opened as the operations behind it', () => {
  const href = (name: string) =>
    new URL(legendRow(name).querySelector('a')!.getAttribute('href')!, 'http://x');

  it('lands on the ledger over the same days, filtered on that slice', async () => {
    await renderOver({ kind: 'range', from: '2026-03-12', to: '2026-08-04' }, [
      { categoryId: 'daily', name: 'Vie quotidienne', total: '300.00', count: 22 },
      { categoryId: null, name: 'Non catégorisé', total: '40.00', count: 3 },
    ]);

    expect(href('Vie quotidienne').pathname).toBe('/operations');
    expect(href('Vie quotidienne').search).toBe('?du=2026-03-12&au=2026-08-04&depenses=daily');
    expect(href('Non catégorisé').searchParams.get('depenses')).toBe('none');
  });

  /** Operations carry a day, so the first whole day from the ring's instant holds the same ones. */
  it('starts a window on the first whole day it covers', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-26T09:30:00.000Z') });
    try {
      await renderCard('1y', [{ categoryId: 'home', name: 'Logement', total: '9.00', count: 9 }]);
    } finally {
      vi.useRealTimers();
    }

    expect(href('Logement').searchParams.get('du')).toBe('2025-10-27');
    expect(href('Logement').searchParams.get('au')).toBeNull();
  });

  it('opens "Autres" on every slice it folds, and only those', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      categoryId: i === 11 ? null : `c${i}`,
      name: `Catégorie ${i}`,
      total: String(100 - i),
      count: 5,
    }));
    await renderCard('all', rows);

    expect(href('Autres').searchParams.get('depenses')).toBe('c7,c8,c9,c10,none');
  });

  // The overview asks for 5 rows so the card beside the to-do stays short.
  it('folds everything past the first four into "Autres" when the overview asks for 5 rows', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      categoryId: `c${i}`,
      name: `Catégorie ${i}`,
      total: String(100 - i),
      count: 5,
    }));
    await renderOver(overWindow('all'), rows, false, 5);

    expect(href('Autres').searchParams.get('depenses')).toBe('c4,c5,c6,c7,c8,c9,c10,c11');
    expect(screen.queryByText('Catégorie 4')).toBeNull();
  });
});

/**
 * The ring and its legend are the same shares twice, and pointing at either half has
 * to say so. What jsdom can hold is one half of that: the legend rows and the state
 * they share. That the arcs answer the same state, and that pointing at an arc lights
 * its row, is a thing a browser proves, not a renderer with no layout.
 */
describe('the expenses ring and its legend, linked in both directions', () => {
  const rows = [
    { categoryId: 'home', name: 'Logement', total: '900.00', count: 12 },
    { categoryId: 'daily', name: 'Vie quotidienne', total: '300.00', count: 22 },
  ];

  it('dims nothing while nobody is pointing at the card', async () => {
    await renderCard('1y', rows);

    // The resting card is the one that was there before the highlight existed: no
    // row paler than another, and no row wearing the pointed-at background.
    for (const name of ['Logement', 'Vie quotidienne']) {
      expect(legendRow(name).style.opacity).toBe('1');
      expect(legendRow(name).className).not.toContain('bg-surface-2');
    }
  });

  it('lights the hovered row and steps the others back', async () => {
    await renderCard('1y', rows);

    fireEvent.mouseEnter(legendRow('Logement'));

    expect(legendRow('Logement').style.opacity).toBe('1');
    expect(legendRow('Logement').className).toContain('bg-surface-2');
    expect(legendRow('Vie quotidienne').style.opacity).toBe('0.3');
  });

  it('returns the card to its resting state as soon as the pointer leaves', async () => {
    await renderCard('1y', rows);

    fireEvent.mouseEnter(legendRow('Logement'));
    fireEvent.mouseLeave(legendRow('Logement'));

    expect(legendRow('Vie quotidienne').style.opacity).toBe('1');
    expect(legendRow('Logement').className).not.toContain('bg-surface-2');
  });
});

/**
 * Pointing at an arc of this ring said nothing at all, while the allocation ring on the
 * very same page named what the pointer was on. So the ring took that card's bubble, the
 * component rather than the look of it, and what these cases hold is the one thing a
 * second bubble could get wrong: a figure in it that the list beside it does not say.
 *
 * 900 and 450 rather than two round shares, so a rounding that drifted would show: two
 * thirds and one third are 67 % and 33 % on the rows, 66,7 % and 33,3 % in the bubble.
 */
describe('the expenses ring, pointed at arc by arc', () => {
  const rows = [
    { categoryId: 'home', name: 'Logement', total: '900.00', count: 12 },
    { categoryId: 'daily', name: 'Vie quotidienne', total: '450.00', count: 22 },
  ];

  /** The amount a legend row prints, as its own last cell writes it. */
  const rowAmount = (name: string) =>
    [...legendRow(name).querySelectorAll('span')].at(-1)!.textContent!;

  it('names the category the pointer is on', async () => {
    const container = await renderCard('1y', rows);

    expect((await arcBubble(container, 0)).textContent).toContain('Logement');
    expect((await arcBubble(container, 1)).textContent).toContain('Vie quotidienne');
  });

  it("prints the row's own amount, character for character", async () => {
    const container = await renderCard('1y', rows);

    // The one assertion that matters: the bubble and the row are one arithmetic, not two
    // that agree today. A card whose list said 900,00 € while its bubble said 900 € would
    // be worse than a card with no bubble.
    expect((await arcBubble(container, 0)).textContent).toContain(rowAmount('Logement'));
    expect((await arcBubble(container, 1)).textContent).toContain(rowAmount('Vie quotidienne'));
  });

  it("prints the row's own share, one decimal further", async () => {
    const container = await renderCard('1y', rows);

    // The rows are a narrow column and round to the unit; the bubble is where the full
    // figure is read, the same relation the allocation legend has with its abbreviated
    // amounts. One figure, two precisions, and never two figures.
    expect(legendRow('Logement').textContent).toContain('67\u202f%');
    expect((await arcBubble(container, 0)).textContent).toContain('66,7\u202f%');
    expect(legendRow('Vie quotidienne').textContent).toContain('33\u202f%');
    expect((await arcBubble(container, 1)).textContent).toContain('33,3\u202f%');
  });

  it('takes its share of the window and not of the whole history', async () => {
    // The denominator is the amount printed in the card's own header, which is what the
    // ring is the whole of. Over a window holding one category that is 100 %, and the
    // sentence under it is what keeps that figure from reading as a habit.
    const container = await renderCard('24h', [rows[0]!]);

    expect((await arcBubble(container, 0)).textContent).toContain('100,0\u202f%');
  });
});

/** Beside the allocation ring, where a second ring would read as the other half of it. */
describe('the expenses card drawn compact, as bars', () => {
  const rows = [
    { categoryId: 'home', name: 'Logement', total: '900.00', count: 2 },
    { categoryId: 'daily', name: 'Vie quotidienne', total: '300.00', count: 1 },
  ];

  it('draws no ring, and a bar per category against the largest', async () => {
    const container = await renderOver(overWindow('1y'), rows, true);
    expect(container.querySelector('svg')).toBeNull();
    expect(legendRow('Logement').textContent?.replace(/\s/g, ' ')).toBe('Logement75 %900,00 €');
    const bar = (name: string) =>
      (legendRow(name).firstElementChild!.lastElementChild!.firstElementChild as HTMLElement).style
        .width;
    // jsdom's serialisation of a fractional width changed with its CSS parser: compare the
    // share, not the spelling of it.
    expect(bar('Logement')).toBe('100%');
    expect(parseFloat(bar('Vie quotidienne'))).toBeCloseTo(100 / 3, 3);
    // And still says when a handful of operations is all there is.
    expect(screen.getByText(/pas vos habitudes/i)).toBeTruthy();
  });
});

describe('the ring, to a screen reader', () => {
  it('names its largest categories, then lays every one out in a table', async () => {
    await renderCard('1y', [
      { categoryId: 'home', name: 'Logement', total: '600.00', count: 4 },
      { categoryId: 'food', name: 'Courses', total: '300.00', count: 9 },
      { categoryId: 'fun', name: 'Loisirs', total: '100.00', count: 3 },
    ]);
    const table = screen.getByRole('table', { name: 'Dépenses, en chiffres' });
    expect(table.previousElementSibling!.textContent).toMatch(
      /^Total\u202f: 1\s000,00\s€\. En tête\u202f: Logement \(60\u202f%\), Courses \(30\u202f%\), Loisirs \(10\u202f%\)\.$/,
    );
    expect([...table.querySelectorAll('tbody th')].map((th) => th.textContent)).toEqual([
      'Logement',
      'Courses',
      'Loisirs',
    ]);
  });
});
