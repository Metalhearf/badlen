import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();

vi.mock('../lib/api', () => ({
  api: { get: (path: string) => get(path), post: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

const { PositionsView } = await import('./Positions');
const i18n = (await import('../i18n')).default;

/**
 * The realized gain is walked from dated buy/sell lots, and nothing in the product
 * writes one: a reader who typed their holdings by hand has none for good. The card
 * used to announce +0,00 EUR, which reads as "you sold nothing at a gain" rather
 * than "nothing here is recorded".
 */
function payload(summary: { unrealized: number; realized: number | null; total: number | null }) {
  return {
    summary,
    positions: [
      {
        id: 'h1',
        name: 'Amundi MSCI World',
        ticker: 'CW8',
        isin: 'LU1681043599',
        kind: 'etf',
        account: 'PEA',
        quantity: 10,
        costBasisUnit: 100,
        price: 150,
        priceDate: '2026-07-31',
        value: 1500,
        weight: 100,
        gainAbs: 500,
        gainPct: 50,
        spark: [1400, 1500],
        editable: { quantity: '10', costBasis: '1000', feesTotal: null, ter: null },
      },
    ],
    pricing: { pricedHoldings: 1, unpricedHoldings: 0, asOf: '2026-07-31' },
  };
}

/** The whole text of one summary tile, found by its label. The page shows the same
 * amounts elsewhere (the tax card), so an assertion has to name the tile it means. */
function tile(label: string): string {
  const heading = screen.getByText(label);
  // French money formatting uses a narrow no-break space before the euro sign, which
  // no assertion typed by hand carries: normalize every space to a plain one.
  return (heading.closest('div')?.textContent ?? '').replace(/\s/g, ' ');
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PositionsView />
    </QueryClientProvider>,
  );
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Positions', () => {
  it('montre un tiret et sa raison quand aucun lot date nest enregistre', async () => {
    get.mockResolvedValue(payload({ unrealized: 500, realized: null, total: null }));
    renderPage();
    await screen.findByText('Vos titres');

    // The latent gain is measured from the cost basis and stays a figure.
    expect(tile('Plus-value latente')).toContain('+500,00 €');
    // The two that need the lots read a dash, and the realized card carries the why.
    expect(tile('Plus-value réalisée')).toContain('—');
    expect(tile('Plus-value réalisée')).toContain(
      "Aucun lot daté d'achat ou de vente n'est enregistré",
    );
    expect(tile('Plus-value totale')).toContain('—');
  });

  it('annonce un vrai zero quand les lots existent et ne disent aucune vente', async () => {
    get.mockResolvedValue(payload({ unrealized: 500, realized: 0, total: 500 }));
    renderPage();
    await screen.findByText('Vos titres');

    expect(tile('Plus-value réalisée')).toContain('+0,00 €');
    expect(tile('Plus-value réalisée')).toContain('Depuis les ventes datées (coût moyen).');
    expect(tile('Plus-value totale')).toContain('+500,00 €');
    expect(screen.queryByText(/Aucun lot daté d'achat/)).toBeNull();
  });

  it('dit la meme chose en anglais', async () => {
    await i18n.changeLanguage('en');
    get.mockResolvedValue(payload({ unrealized: 500, realized: null, total: null }));
    renderPage();
    await screen.findByText('Your securities');
    expect(screen.getByText(/No dated buy or sell lot is on file/)).toBeTruthy();
    await i18n.changeLanguage('fr');
  });
});
