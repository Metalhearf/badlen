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

/** One row of the answer, with the nullable fields written as nullable: the page
 * shows a different sentence for each of them, so a fixture inferred from one happy
 * example could not express the cases below. */
interface FixtureRow {
  id: string;
  name: string;
  ticker: string | null;
  isin: string | null;
  kind: string;
  account: string;
  quantity: number;
  costBasisUnit: number | null;
  price: number | null;
  priceDate: string | null;
  worthlessAt: string | null;
  quoteCurrency: string | null;
  value: number | null;
  weight: number;
  gainAbs: number | null;
  gainPct: number | null;
  spark: number[];
  editable: {
    quantity: string;
    costBasis: string | null;
    feesTotal: string | null;
    ter: string | null;
  };
}

interface Fixture {
  summary: { unrealized: number; realized: number | null; total: number | null };
  positions: FixtureRow[];
  pricing: {
    pricedHoldings: number;
    unpricedHoldings: number;
    asOf: string | null;
    foreignCurrency: string[];
  };
}

/**
 * The realized gain is walked from dated buy/sell lots, and nothing in the product
 * writes one: a reader who typed their holdings by hand has none for good. The card
 * used to announce +0,00 EUR, which reads as "you sold nothing at a gain" rather
 * than "nothing here is recorded".
 */
function payload(summary: {
  unrealized: number;
  realized: number | null;
  total: number | null;
}): Fixture {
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
        worthlessAt: null,
        quoteCurrency: null,
        value: 1500,
        weight: 100,
        gainAbs: 500,
        gainPct: 50,
        spark: [1400, 1500],
        editable: { quantity: '10', costBasis: '1000', feesTotal: null, ter: null },
      },
    ],
    pricing: { pricedHoldings: 1, unpricedHoldings: 0, asOf: '2026-07-31', foreignCurrency: [] },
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

  /**
   * A line quoted in another currency has a stored quote nothing here converts, so
   * it is worth nothing in every total for good. "Cours indisponible" is what an
   * outage looks like as well, and it invites a refresh that can never work.
   */
  it('nomme la devise sur la ligne cotee ailleurs, et non un cours indisponible', async () => {
    const data = payload({ unrealized: 0, realized: null, total: null });
    data.positions[0] = {
      ...data.positions[0]!,
      name: 'Apple',
      ticker: 'AAPL',
      price: null,
      value: null,
      priceDate: null,
      quoteCurrency: 'USD',
      gainAbs: null,
      gainPct: null,
    };
    data.pricing = { pricedHoldings: 0, unpricedHoldings: 1, asOf: null, foreignCurrency: ['USD'] };
    get.mockResolvedValue(data);
    renderPage();
    await screen.findByText('Vos titres');

    expect(screen.getByText('Coté en USD, non converti')).toBeTruthy();
    expect(screen.queryByText('Cours indisponible')).toBeNull();
    // And the sentence under the table says the same thing about the total.
    expect(screen.getByText(/1 ligne cotée en USD/).textContent?.replace(/\s/g, ' ')).toContain(
      "aucune conversion de devise n'est faite ici",
    );
  });

  it('garde « cours indisponible » quand la ligne est simplement sans cours', async () => {
    const data = payload({ unrealized: 0, realized: null, total: null });
    data.positions[0] = {
      ...data.positions[0]!,
      price: null,
      value: null,
      priceDate: null,
      quoteCurrency: null,
      gainAbs: null,
      gainPct: null,
    };
    data.pricing = { pricedHoldings: 0, unpricedHoldings: 1, asOf: null, foreignCurrency: [] };
    get.mockResolvedValue(data);
    renderPage();
    await screen.findByText('Vos titres');

    expect(screen.getByText('Cours indisponible')).toBeTruthy();
    expect(screen.queryByText(/non converti/)).toBeNull();
  });

  /**
   * The three sentences a blank price cell can carry are now three, and they must not
   * be confusable: a source is down and may come back, a currency nothing converts and
   * never will, and a line the reader has declared dead. Only the last one has a value
   * next to it, and it is zero.
   */
  it('dit la valeur nulle declaree, et non un cours indisponible', async () => {
    const data = payload({ unrealized: -1000, realized: null, total: null });
    data.positions[0] = {
      ...data.positions[0]!,
      name: 'Wirecard',
      ticker: 'WDI',
      price: null,
      priceDate: null,
      worthlessAt: '2026-07-28',
      value: 0,
      gainAbs: -1000,
      gainPct: -100,
      spark: [1400, 0],
    };
    data.pricing = { pricedHoldings: 0, unpricedHoldings: 0, asOf: null, foreignCurrency: [] };
    get.mockResolvedValue(data);
    renderPage();
    await screen.findByText('Vos titres');

    expect(screen.getByText('Sans valeur, déclaré')).toBeTruthy();
    expect(screen.queryByText('Cours indisponible')).toBeNull();
    // The value is a figure and not a dash: the amount is known, it is nothing.
    const row = screen.getByText('Sans valeur, déclaré').closest('tr')!;
    expect(row.textContent?.replace(/\s/g, ' ')).toContain('0,00 €');
    // And nothing tells the reader the total is incomplete, because it is not.
    expect(screen.queryByText(/n'est pas comptée dans ce total/)).toBeNull();
  });

  it('dit la valeur nulle declaree en anglais aussi', async () => {
    await i18n.changeLanguage('en');
    const data = payload({ unrealized: -1000, realized: null, total: null });
    data.positions[0] = {
      ...data.positions[0]!,
      price: null,
      priceDate: null,
      worthlessAt: '2026-07-28',
      value: 0,
      gainAbs: -1000,
      gainPct: -100,
    };
    get.mockResolvedValue(data);
    renderPage();
    await screen.findByText('Your securities');
    expect(screen.getByText('Worth nothing, declared')).toBeTruthy();
    await i18n.changeLanguage('fr');
  });
});
