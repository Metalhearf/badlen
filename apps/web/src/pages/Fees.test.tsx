import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();

vi.mock('../lib/api', () => ({
  api: { get: (path: string) => get(path), post: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

const { Fees } = await import('./Fees');
const i18n = (await import('../i18n')).default;

/** recharts measures a box jsdom never lays out; without these it draws nothing. */
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as never;
Element.prototype.getBoundingClientRect = () =>
  ({ width: 640, height: 224, top: 0, left: 0, right: 640, bottom: 224, x: 0, y: 0 }) as DOMRect;

/** The whole answer of GET /fees, with the parts a case does not care about emptied. */
function payload(over: Record<string, unknown> = {}) {
  return {
    totalPaid: 600,
    holdingsFees: 570,
    transactionFees: 30,
    investedValue: 100000,
    pctOfInvested: 0.6,
    avgTer: 0.3,
    projected: { years: 20, amount: 6000, ter: 0.3 },
    byAccount: [{ accountId: 'a', name: 'PEA', category: 'investissement', fees: 570 }],
    byYear: [{ year: 2025, fees: 30 }],
    funds: [],
    ...over,
  };
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Fees />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** react-query hands its answer over a macrotask later; ticks rather than a poll. */
async function settle(ticks = 4) {
  for (let i = 0; i < ticks; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * What the cost-of-ownership page claims, and the two claims it must never make with
 * nothing to back them: a percentage printed where there is nothing to divide by, and a
 * chart whose bars add up to a fraction of the total above them with nothing on the page
 * saying why.
 */
describe('Frais : ce que la page affirme', () => {
  it('remplace le pourcentage par un tiret quand il n y a rien a diviser', async () => {
    // A reader holding coins and a livret: fees paid, no invested line. A tile reading
    // "0,00 %" there is not an absence of answer, it is the claim that this portfolio
    // costs its owner nothing.
    get.mockResolvedValue(payload({ investedValue: 0, pctOfInvested: null }));
    renderPage();
    await settle();

    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText('0,00 %')).toBeNull();
    expect(screen.getByText(/il n'y a pas de base à rapporter/)).toBeTruthy();
  });

  it('dit de quoi le pourcentage est fait quand il en affiche un', async () => {
    // One figure on a tile reads as a rate. This one is years of fees over one day's
    // value, and the two are not even over the same accounts.
    get.mockResolvedValue(payload());
    renderPage();
    await settle();

    expect(screen.getByText('0,60 %')).toBeTruthy();
    expect(screen.getByText(/Depuis l'origine, sur votre valeur investie/)).toBeTruthy();
  });

  it('explique pourquoi les barres annuelles ne font pas le total', async () => {
    // The imported portfolio: most of what was paid is a cumulative amount typed on a
    // line, which carries no date and can be in no bar.
    get.mockResolvedValue(payload());
    renderPage();
    await settle();

    expect(screen.getByText(/dans aucune barre/)).toBeTruthy();
  });

  it('ne dit rien de tel quand chaque euro paye porte une date', async () => {
    // Nothing to explain: the bars add up to the tile, so a sentence about undated fees
    // would send the reader looking for a difference that is not there.
    get.mockResolvedValue(
      payload({
        totalPaid: 30,
        holdingsFees: 0,
        byAccount: [],
        byYear: [{ year: 2025, fees: 30 }],
      }),
    );
    renderPage();
    await settle();

    expect(screen.queryByText(/dans aucune barre/)).toBeNull();
  });

  /**
   * jsdom lays nothing out, so the two lines this test names cannot be measured here:
   * the shape was measured in a real browser, at 320, 390, 430 and 768px, where the
   * title and its subtitle each broke into a column of two to four lines beside each
   * other. What jsdom can hold is the one rule that decided it: the row wraps, so the
   * subtitle drops under the title instead of sharing the line with it.
   */
  it('laisse le sous-titre de la carte des fonds passer sous le titre', async () => {
    get.mockResolvedValue(payload());
    renderPage();
    await settle();

    const title = screen.getByText('Frais courants des fonds');
    const row = title.parentElement;
    expect(row?.className).toContain('flex-wrap');
    expect(row?.textContent).toContain('Le pourcentage annuel prélevé par chaque fonds');
  });
});
