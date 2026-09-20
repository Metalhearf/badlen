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
const { HeldLinesOverview } = await import('./HeldLinesOverview');
const i18n = (await import('../../i18n')).default;

/**
 * Corriger une ligne depuis la rangée qui la déclare.
 *
 * La correction n'a jamais eu qu'une porte dans le produit, et ce fichier la tient. Elle
 * était au fond du panneau que le nom de la ligne ouvre ; elle est maintenant sur la
 * rangée elle-même, derrière le crayon que toutes les autres listes de cette application
 * dessinent, donc atteignable sans ouvrir quoi que ce soit d'autre. Sept gestes n'ont pas
 * d'autre chemin -- la quantité saisie, le montant investi, les frais, le TER, la date
 * d'entrée, la déclaration de non-valeur, la suppression de la ligne -- et c'est pour cette
 * raison qu'ils sont vérifiés ici.
 *
 * Les deux endroits qui listent une ligne sont tenus tous les deux : l'onglet Lignes d'un
 * compte, et /patrimoine/lignes qui les croise. Ce qui disparaît d'ici disparaît là-bas, et un
 * crayon posé sur une seule des deux listes serait une capacité perdue sur l'autre.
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

function serve() {
  get.mockImplementation((path: string) => {
    // The overview reads `summary` and `pricing` off the same answer the account's tab
    // filters, so one shape serves both renders.
    if (path === '/positions') {
      return Promise.resolve({
        summary: { unrealized: 5000, realized: null, total: null },
        positions: [LINE],
        pricing: { pricedHoldings: 1, unpricedHoldings: 0, asOf: null },
      });
    }
    return Promise.resolve([]);
  });
}

function mount(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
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

/**
 * Ce qu'un lecteur fait : presser le crayon de la rangée, nommé d'après la ligne.
 *
 * Nommé d'après elle et non « Corriger » : une liste de quarante titres annoncerait
 * autrement quarante boutons portant le même mot, et rien pour les distinguer.
 */
async function openCorrection(
  node: React.ReactNode = <AccountContents account={ACCOUNT as never} />,
) {
  serve();
  mount(node);
  await settle();
  await act(async () => {
    screen.getByRole('button', { name: 'Corriger la ligne Mappemonde Actions' }).click();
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

describe('corriger une ligne depuis la rangee de la fiche du compte', () => {
  it('ouvre la correction sur le crayon de la rangee, et nomme le titre quelle concerne', async () => {
    const dialog = await openCorrection();

    expect(dialog.textContent).toContain('Corriger cette ligne');
    expect(dialog.textContent).toContain('Mappemonde Actions');
  });

  it('offre les sept gestes dont elle est la seule porte', async () => {
    const dialog = await openCorrection();
    const said = dialog.textContent?.replace(/\s+/g, ' ') ?? '';

    // Les quatre chiffres saisis à la main, le jour d'entrée, la déclaration de non-valeur.
    expect(repairQuantity()).toBeTruthy();
    expect(screen.getByLabelText(/montant investi/i)).toBeTruthy();
    expect(screen.getByLabelText(/frais payés/i)).toBeTruthy();
    expect(screen.getByLabelText(/frais courants/i)).toBeTruthy();
    expect(screen.getByLabelText(/date d'entrée/i)).toBeTruthy();
    expect(said).toContain('Cette ligne ne vaut plus rien');
    // Et la suppression, qui est le geste que rien ne défait.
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

/**
 * La deuxième liste qui montre une ligne, et l'autre porte du panneau : ce qui vaut sur
 * l'onglet d'un compte vaut ici, sur les lignes de tous les comptes à la fois.
 */
describe('corriger une ligne depuis la vue de toutes les lignes', () => {
  it('porte le meme crayon, nomme de la meme facon', async () => {
    const dialog = await openCorrection(<HeldLinesOverview />);

    expect(dialog.textContent).toContain('Corriger cette ligne');
    expect(dialog.textContent).toContain('Mappemonde Actions');
    expect(repairQuantity().value).toBe('100');
  });

  it('ecrit sur la route du compte qui porte la ligne', async () => {
    await openCorrection(<HeldLinesOverview />);
    const { fireEvent } = await import('@testing-library/react');

    fireEvent.change(repairQuantity(), { target: { value: '10' } });
    await act(async () => {
      screen.getByRole('button', { name: /^enregistrer$/i }).click();
    });

    // Le compte vient de la ligne et non de l'écran : cette vue croise les enveloppes.
    expect(patch.mock.calls[0]![0]).toBe('/accounts/acc-1/holdings/h1');
  });
});
