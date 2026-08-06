import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../../test/localStorage';
import toolsFr from '../../i18n/locales/fr/tools.json';
import toolsEn from '../../i18n/locales/en/tools.json';

installLocalStorage();

const get = vi.fn();

vi.mock('../../lib/api', () => ({
  api: { get: (path: string) => get(path), post: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

const i18n = (await import('../../i18n')).default;
await i18n.changeLanguage('fr');
const { MonteCarlo } = await import('./MonteCarlo');

/**
 * jsdom lays nothing out, so recharts' responsive container measures a box of zero
 * and draws no SVG at all. Nothing here asserts on a path, but a container that never
 * mounts would also swallow whatever throws inside one.
 */
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as never;
Element.prototype.getBoundingClientRect = () =>
  ({ width: 640, height: 208, top: 0, left: 0, right: 640, bottom: 208, x: 0, y: 0 }) as DOMRect;

function renderPage(net: string) {
  get.mockResolvedValue({ netWorth: { net } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <MonteCarlo />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** Percentages come out with a narrow no-break space; compare on a plain one. */
const plain = (s: string | null | undefined) => (s ?? '').replace(/\s/g, ' ');

/**
 * The headline percentage, found through the label beside it. A bare match on a
 * percentage would also catch the six in the calibration table and the ticks of the
 * ruin curve's axis.
 */
const successRate = () => {
  // The same words label the table column, so the headline is named by its tag.
  const headline = screen.getByText('Scénarios qui tiennent', { selector: 'span' }).parentElement!;
  return plain(within(headline).getByText(/^\d+\s*%$/).textContent).trim();
};

const rateSlider = () => document.querySelectorAll('input[type=range]')[0]!;

/**
 * Let the deferred results land.
 *
 * The page defers the simulation so a slider thumb stays on the finger, and it seeds
 * its capital from the query in an effect. Neither settles inside the act() that
 * `fireEvent` and `render` already wrap: a transition needs the macrotask after it, so
 * reading the figure straight away caught the 100 % of a capital still at zero.
 */
const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('MonteCarlo', () => {
  /**
   * The acceptance criterion the whole page turns on: the slider and the success rate
   * work together, and the reader can see the rate move under their finger. Three
   * percent has to be visibly safer than five, on the same drawn markets.
   */
  it('fait bouger le taux de réussite quand on déplace le taux de retrait', async () => {
    renderPage('220000.00');
    await screen.findByText('Le faisceau des trajectoires');
    await settle();

    const at4 = successRate();
    fireEvent.change(rateSlider(), { target: { value: '3' } });
    await settle();
    const at3 = successRate();
    fireEvent.change(rateSlider(), { target: { value: '5' } });
    await settle();
    const at5 = successRate();

    const value = (shown: string) => Number(shown.replace(/[^\d]/g, ''));
    expect(value(at3)).toBeGreaterThan(value(at4));
    expect(value(at4)).toBeGreaterThan(value(at5));
    // Visible, not a rounding wobble: the control has to be worth having.
    expect(value(at3) - value(at5)).toBeGreaterThan(15);
  });

  /** Reproducible: two mounts of the same net worth draw the same picture. */
  it('affiche le même tirage à chaque ouverture', async () => {
    renderPage('220000.00');
    await screen.findByText('Le faisceau des trajectoires');
    await settle();
    const first = successRate();
    cleanup();

    renderPage('220000.00');
    await screen.findByText('Le faisceau des trajectoires');
    await settle();
    expect(successRate()).toBe(first);
    // And not the 100 % of a page that has not run yet.
    expect(first).not.toBe('100 %');
  });

  /** The fan starts from the reader's own money, not from a textbook million. */
  it('part du patrimoine du lecteur', async () => {
    renderPage('220000.00');
    await screen.findByText('Le faisceau des trajectoires');
    await settle();
    const capital = document.querySelector<HTMLInputElement>('input[type=number]');
    expect(capital?.value).toBe('220000');
    // 4 % of it, which is what the slider says it withdraws.
    expect(plain(document.body.textContent)).toContain('8 800 € par an');
  });

  /**
   * An account with nothing in it gets a sentence and a way out. An empty pair of
   * axes would be worse than useless: it would look like a forecast of nothing.
   */
  it('propose une phrase, pas un graphique vide, quand il n’y a rien', async () => {
    renderPage('0.00');
    await screen.findByText("Rien à faire tourner pour l'instant");
    expect(screen.queryByText('Le faisceau des trajectoires')).toBeNull();
    expect(screen.getByRole('link', { name: 'Ajouter un compte' })).toBeTruthy();
  });

  /**
   * The honesty requirements, which matter more than the charts: the assumptions and
   * the omissions are on screen, and the success rate is never sold as a promise.
   */
  it('affiche ses hypothèses, ses oublis, et refuse de promettre', async () => {
    renderPage('220000.00');
    await screen.findByText('Le faisceau des trajectoires');
    await settle();
    const text = plain(document.body.textContent);

    expect(text).toContain('5 % par an, au sens de la médiane composée');
    expect(text).toContain('15 % par an');
    expect(text).toContain("prélevé en début d'année");
    expect(text).toContain("euros d'aujourd'hui");
    expect(text).toContain('graine fixe');
    expect(text).toContain('Ne sont comptés nulle part: la fiscalité, les frais');
    expect(text).toContain('Il ne prédit pas votre vie');
    expect(text).toContain('Badlen ne donne aucun conseil en investissement');
  });

  /**
   * The order of the two middle blocks is an editorial decision, not an accident of the
   * file: a reader who has just moved the sliders asks "and what would another rate
   * give?", which the calibration table answers at once. The two orders are the deeper
   * point about sequence and land after that practical comparison.
   */
  it('place la table de calibrage avant les deux ordres', async () => {
    renderPage('220000.00');
    await screen.findByText('Le faisceau des trajectoires');
    await settle();

    const table = screen.getByText(toolsFr.monteCarlo.table.title);
    const ordering = screen.getByText(toolsFr.monteCarlo.ordering.title);
    expect(table.compareDocumentPosition(ordering) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  /**
   * The five limits are an array in the locale files, which the parity sweep treats as
   * one leaf: it cannot see one language carrying four of them and the other five.
   */
  it('énumère les mêmes limites dans les deux langues', async () => {
    const fr = toolsFr.monteCarlo.limits.list;
    const en = toolsEn.monteCarlo.limits.list;
    expect(fr).toHaveLength(5);
    expect(en).toHaveLength(fr.length);
    expect(fr.map((l) => l.title)).not.toEqual(en.map((l) => l.title));

    renderPage('220000.00');
    await screen.findByText("Quand ne pas s'y fier");
    for (const limit of fr) expect(screen.getByText(limit.title)).toBeTruthy();
  });
});
