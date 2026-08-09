import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { TimeWindow } from '@badlen/shared';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();

vi.mock('../lib/api', () => ({
  api: { get: (path: string) => get(path) },
  ApiError: class extends Error {},
}));

// recharts is heavy enough that a `lazy` boundary over it costs most of a test's
// budget; this component imports it directly, so the module is pulled in here before
// anything renders and the first render finds it warm.
await import('recharts');
const { ExpensesDonutCard } = await import('./ExpensesDonutCard');
const i18n = (await import('../i18n')).default;

interface Row {
  categoryId: string | null;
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

async function renderCard(window: TimeWindow, rows: Row[] = []) {
  get.mockResolvedValue(rows);

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ExpensesDonutCard window={window} />
    </QueryClientProvider>,
  );
  await settle();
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
describe('la carte des depenses, sur la fenetre de la page', () => {
  it('demande un instant, pas un jour, pour que 24h veuille dire 24 heures', async () => {
    await renderCard('24h');

    const asked = get.mock.calls[0]![0] as string;
    const from = decodeURIComponent(new URL(asked, 'http://x').searchParams.get('from')!);
    // A date-only bound would round a 24 hour window to somewhere between 0 and 24
    // hours wide, depending on the time of day it was read at.
    expect(from).toMatch(/T\d{2}:\d{2}/);
    const hours = (Date.now() - Date.parse(from)) / 3_600_000;
    expect(Math.round(hours)).toBe(24);
  });

  it('ne demande aucune borne basse sur « Tout »', async () => {
    await renderCard('all');

    expect(get.mock.calls[0]![0]).toBe('/categories/summary');
  });

  it('dit qu’il ne s’est rien passe, plutot que de dessiner un anneau vide', async () => {
    await renderCard('7d');

    expect(screen.getByText(/aucune dépense sur cette période/i)).toBeTruthy();
    // Naming the window is what tells the reader the emptiness is that of a week.
    expect(screen.getByText('7 jours')).toBeTruthy();
  });

  it('refuse de laisser une seule operation passer pour une habitude', async () => {
    await renderCard('24h', [{ categoryId: 'home', name: 'Logement', total: '900.00', count: 1 }]);

    // The ring does say 100 %, because that is the arithmetic of the window. What
    // it may not do is leave that figure standing alone.
    expect(screen.getByText(/100/)).toBeTruthy();
    expect(screen.getByText(/pas vos habitudes/i)).toBeTruthy();
  });

  it('se tait sur les habitudes des que la fenetre en porte assez', async () => {
    await renderCard('1y', [
      { categoryId: 'home', name: 'Logement', total: '900.00', count: 4 },
      { categoryId: 'daily', name: 'Vie quotidienne', total: '300.00', count: 22 },
    ]);

    expect(screen.queryByText(/pas vos habitudes/i)).toBeNull();
    expect(screen.getByText(/1 an · 26 opérations/)).toBeTruthy();
  });
});

/**
 * The ring and its legend are the same shares twice, and pointing at either half has
 * to say so. What jsdom can hold is one half of that: the legend rows and the state
 * they share. That the arcs answer the same state, and that pointing at an arc lights
 * its row, is a thing a browser proves, not a renderer with no layout.
 */
describe('l’anneau des depenses et sa legende, lies dans les deux sens', () => {
  const rows = [
    { categoryId: 'home', name: 'Logement', total: '900.00', count: 12 },
    { categoryId: 'daily', name: 'Vie quotidienne', total: '300.00', count: 22 },
  ];

  it('n’efface rien tant que personne ne pointe la carte', async () => {
    await renderCard('1y', rows);

    // The resting card is the one that was there before the highlight existed: no
    // row paler than another, and no row wearing the pointed-at background.
    for (const name of ['Logement', 'Vie quotidienne']) {
      expect(legendRow(name).style.opacity).toBe('1');
      expect(legendRow(name).className).not.toContain('bg-surface-2');
    }
  });

  it('eclaire une ligne survolee et fait reculer les autres', async () => {
    await renderCard('1y', rows);

    fireEvent.mouseEnter(legendRow('Logement'));

    expect(legendRow('Logement').style.opacity).toBe('1');
    expect(legendRow('Logement').className).toContain('bg-surface-2');
    expect(legendRow('Vie quotidienne').style.opacity).toBe('0.3');
  });

  it('rend la carte a son etat de repos des que le pointeur sort', async () => {
    await renderCard('1y', rows);

    fireEvent.mouseEnter(legendRow('Logement'));
    fireEvent.mouseLeave(legendRow('Logement'));

    expect(legendRow('Vie quotidienne').style.opacity).toBe('1');
    expect(legendRow('Logement').className).not.toContain('bg-surface-2');
  });
});
