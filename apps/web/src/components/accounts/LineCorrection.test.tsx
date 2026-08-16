import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const get = vi.fn();
const patch = vi.fn();

vi.mock('../../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: vi.fn(),
    patch: (path: string, body?: unknown) => patch(path, body),
    del: vi.fn(),
  },
  ApiError: class extends Error {},
}));

const { AccountContents } = await import('./AccountContents');
const i18n = (await import('../../i18n')).default;

/**
 * Corriger une ligne depuis la fiche de son compte.
 *
 * /positions n'existe plus, et la correction n'a jamais eu qu'une porte : ce fichier la
 * tient. Elle est au bas du panneau que le nom de la ligne ouvre -- la courbe, la
 * composition, le fil des ordres, puis « Corriger cette ligne » -- et les quatre choses
 * qu'elle est la seule à savoir faire sont vérifiées ici pour cette raison : corriger les
 * chiffres saisis, dater l'entrée de la ligne dans le patrimoine, la déclarer sans
 * valeur, la supprimer.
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
  name: 'PEA Bourse Direct',
  type: 'pea',
  institution: 'Bourse Direct',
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
  name: 'Amundi MSCI World',
  ticker: 'CW8',
  isin: 'LU1681043599',
  kind: 'etf',
  accountId: 'acc-1',
  accountName: 'PEA Bourse Direct',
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

function renderTab() {
  get.mockImplementation((path: string) => {
    if (path === '/positions') return Promise.resolve({ positions: [LINE] });
    // The panel of a line asks for that line's own detail: its rebuilt curve and its
    // dated orders, and then whether a source has a breakdown of what it holds. This
    // file is about the four gestures beside them, so it answers a line that carries
    // none of the three -- in the shape each route answers in, since a fake handing back
    // an array would be a crash this tab never has.
    if (path === `/positions/${LINE.id}`) return Promise.resolve({ history: [], lots: [] });
    if (path === `/positions/${LINE.id}/composition`) return Promise.resolve(null);
    return Promise.resolve([]);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccountContents account={ACCOUNT as never} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** react-query settles on a macrotask, which `act` alone never lets through. */
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/** Ce qu'un lecteur fait : ouvrir la ligne par son nom, ce qui ouvre son panneau. */
async function openCorrection() {
  renderTab();
  await settle();
  await act(async () => {
    screen.getByRole('button', { name: /Ouvrir la ligne Amundi MSCI World/ }).click();
  });
  return screen.getByRole('dialog');
}

/**
 * La quantité de la ligne, et non celle d'un ordre.
 *
 * Le panneau porte les deux : la quantité détenue, que le formulaire de correction saisit
 * tant qu'aucun lot ne la décide, et la quantité d'un lot que l'on ajoute. Elles portent le
 * même mot parce qu'elles se disent avec le même mot ; c'est leur identifiant qui les
 * sépare, et la légende du groupe de champs qui le dit à qui entend l'écran.
 */
function repairQuantity(): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>('Quantité', { selector: '#repair-quantity' });
}

describe('corriger une ligne depuis la fiche de son compte', () => {
  it('ouvre la correction sur le nom de la ligne, et nomme le titre quelle concerne', async () => {
    const dialog = await openCorrection();

    expect(dialog.textContent).toContain('Corriger cette ligne');
    expect(dialog.textContent).toContain('Amundi MSCI World');
  });

  it('offre les quatre gestes qui ont quitte la page Positions', async () => {
    const dialog = await openCorrection();
    const said = dialog.textContent?.replace(/\s+/g, ' ') ?? '';

    // Les chiffres saisis à la main, le jour d'entrée, la déclaration de non-valeur.
    expect(repairQuantity()).toBeTruthy();
    expect(screen.getByLabelText(/montant investi/i)).toBeTruthy();
    expect(screen.getByLabelText(/date d'entrée/i)).toBeTruthy();
    expect(said).toContain('Cette ligne ne vaut plus rien');
    // Et la suppression, qui est la seule chose que cette page peut faire disparaître.
    expect(screen.getByRole('button', { name: /supprimer la ligne/i })).toBeTruthy();
  });

  it('ecrit sur la route du compte, avec les valeurs stockees et non les affichees', async () => {
    await openCorrection();
    const { fireEvent } = await import('@testing-library/react');

    fireEvent.change(repairQuantity(), { target: { value: '10' } });
    await act(async () => {
      screen.getByRole('button', { name: /^enregistrer$/i }).click();
    });

    expect(patch).toHaveBeenCalledTimes(1);
    const [path, body] = patch.mock.calls[0] as [string, Record<string, unknown>];
    expect(path).toBe('/accounts/acc-1/holdings/h1');
    // Le montant investi a suivi la quantité au prorata, ce qui laisse le prix de
    // revient par unité intact : c'est la fausse perte que cette page ne produit plus.
    expect(body).toMatchObject({ quantity: '10', costBasis: '1500.00' });
  });
});
