import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const get = vi.fn();
const post = vi.fn();
const patch = vi.fn();
const del = vi.fn();

vi.mock('../../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: (path: string, body?: unknown) => post(path, body),
    patch: (path: string, body?: unknown) => patch(path, body),
    del: (path: string) => del(path),
  },
  ApiError: class extends Error {},
}));

const { AccountContents } = await import('./AccountContents');
const i18n = (await import('../../i18n')).default;

/**
 * Le panneau d'une ligne : ce qu'il montre, et ce qu'il ne porte plus.
 *
 * Il a porté trois blocs de plus -- le fil des lots datés, le formulaire qui en ajoutait
 * un, celui qui réparait la ligne -- et les trois sont partis vers des endroits à eux :
 * un ordre est un mouvement du compte et vit dans l'onglet Mouvements
 * (`OrderRecording.test.tsx`), une réparation est un geste sur la ligne et vit derrière le
 * crayon de sa rangée (`LineCorrection.test.tsx`). Ce qui reste ici est une lecture, et
 * c'est cette moitié-ci qui empêche l'un des trois de revenir s'empiler dessus : un
 * formulaire de plus dans ce panneau fait rougir ce fichier.
 *
 * La deuxième porte du panneau, l'onglet Lignes d'un compte, est celle qui est pilotée ici.
 * L'autre, /lignes, ouvre le même composant avec les mêmes props.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const ACCOUNT = {
  id: 'acc-1',
  name: 'PEA Parquet Direct',
  type: 'pea',
  institution: 'Parquet Direct',
  currency: 'EUR',
  iban: null,
  bic: null,
  assetClass: 'equities' as const,
  valueEur: '20000.00',
  gainAbs: null,
  gainPct: null,
  costBasis: null,
  archived: false,
  openedAt: null,
  realEstateKind: null,
  areaSqm: null,
  address: null,
  builtYear: null,
  priceAsOf: null,
  priceAsOfByKind: {},
  balanceAsOf: null,
  cashEur: null,
  unpricedHoldings: 0,
  pricedHoldings: 1,
  foreignCurrency: [],
};

/** Une ligne du compte, telle que GET /positions la rend. */
const LINE = {
  id: 'h1',
  name: 'Mappemonde Actions',
  ticker: 'CW8',
  isin: 'ZZTESTETF018',
  kind: 'etf',
  accountId: 'acc-1',
  accountName: 'PEA Parquet Direct',
  accountType: 'pea',
  accountOpenedAt: null,
  quantity: 100,
  quantityFromLots: false,
  costBasis: 15000,
  costBasisUnit: 150,
  price: 200,
  value: 20000,
  priceDate: '2026-08-14',
  worthlessAt: null,
  quoteCurrency: null,
  weight: 100,
  gainAbs: 5000,
  gainPct: 33.33,
  feesTotal: null,
  feesFromLots: false,
  spark: [19000, 20000],
  editable: {
    quantity: '100',
    costBasis: '15000.00',
    feesTotal: null,
    ter: null,
    worthlessAt: null,
    entryDate: null,
  },
};

/** Deux points de courbe et un ordre marqué dessus, ce que GET /positions/:id rend. */
const DETAIL = {
  history: [
    { date: '2026-01-01', value: 18000 },
    { date: '2026-08-01', value: 20000 },
  ],
  lots: [{ date: '2026-03-12', type: 'buy' }],
};

function serve() {
  get.mockImplementation((path: string) => {
    if (path === '/positions') return Promise.resolve({ positions: [LINE] });
    if (path === '/positions/h1') return Promise.resolve(DETAIL);
    if (path === '/positions/h1/composition') return Promise.resolve(null);
    return Promise.resolve([]);
  });
}

/** react-query settles on a macrotask, which `act` alone never lets through. */
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/** Ce qu'un lecteur fait : ouvrir la ligne par son nom, depuis l'onglet qui la liste. */
async function openPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccountContents account={ACCOUNT as never} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  await settle();
  await act(async () => {
    screen.getByRole('button', { name: /Ouvrir la ligne Mappemonde Actions/ }).click();
  });
  await settle();
  return screen.getByRole('dialog');
}

describe('the name of the line opens a reading of the line', () => {
  it('names the security, its curve and its composition', async () => {
    serve();
    const panel = await openPanel();
    const said = panel.textContent?.replace(/\s+/g, ' ') ?? '';

    expect(said).toContain('Mappemonde Actions');
    expect(said).toContain('Valeur dans le temps');
    // La composition demande sa propre route, qui n'a rien pour ce titre : elle ne dessine
    // alors rien du tout, et c'est la réponse et non un vide inexpliqué.
    expect(get.mock.calls.flat()).toContain('/positions/h1/composition');
  });

  it('carries no form at all: neither an order nor a repair of the line', async () => {
    serve();
    const panel = await openPanel();
    const said = panel.textContent?.replace(/\s+/g, ' ') ?? '';

    // Le fil des lots et son formulaire d'ajout.
    expect(said).not.toContain('Historique des lots');
    expect(panel.querySelector('table')).toBeNull();
    expect(document.getElementById('lot-date')).toBeNull();
    // La réparation de la ligne, et le geste que rien ne défait.
    expect(said).not.toContain('Corriger cette ligne');
    expect(document.getElementById('repair-quantity')).toBeNull();
    expect(document.getElementById('repair-ter')).toBeNull();
    expect(screen.queryByRole('button', { name: /supprimer la ligne/i })).toBeNull();
    // Et rien n'écrit depuis ce panneau : les trois routes sont muettes.
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });

  it('closes, and hands the row back where it was', async () => {
    serve();
    await openPanel();

    await act(async () => {
      screen.getByRole('button', { name: 'Annuler' }).click();
    });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: /Ouvrir la ligne Mappemonde Actions/ })).toBeTruthy();
  });
});
