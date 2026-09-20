import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { installLocalStorage } from '../test/localStorage';
import type { AccountRow } from '../lib/accounts';
import type { Goal, GoalsResponse } from '../lib/goals';
import type { ProfileData } from '../lib/profile';

installLocalStorage();

const get = vi.fn();

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    api: {
      get: (path: string) => get(path),
      post: vi.fn(),
      put: vi.fn(),
      patch: vi.fn(),
      del: vi.fn(),
    },
  };
});

const i18n = (await import('../i18n')).default;
const { InsightsGrid } = await import('./InsightsGrid');
const { Goals } = await import('../pages/Goals');

const account = (id: string, name: string, type: string, valueEur: string): AccountRow =>
  ({
    id,
    name,
    type,
    institution: null,
    assetClass: 'cash',
    valueEur,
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
    balanceAsOf: null,
    unpricedHoldings: 0,
    pricedHoldings: 0,
  }) as AccountRow;

/**
 * Les deux comptes liquides du propriétaire, dont un seul finance le matelas.
 *
 * C'est la forme exacte où les deux écrans divergeaient : la page divisait par le compte
 * lié et affichait 66,2, la tuile divisait par les deux et affichait 99, pour un lecteur
 * à qui le produit avait demandé de désigner l'un des deux.
 */
const ACCOUNTS = [
  account('acc-pelican', 'Banque du Toucan', 'checking', '49638.00'),
  account('acc-livret', 'Livret A', 'savings', '24979.22'),
];

const CUSHION: Goal = {
  id: 'cushion-1',
  kind: 'cushion',
  name: 'cushion',
  icon: null,
  targetAmount: '2250.00',
  monthlyExpenses: '750.00',
  monthsCovered: 3,
  horizonMonths: null,
  contributionAmount: null,
  contributionFrequency: null,
  accountIds: ['acc-pelican'],
  createdAt: '2026-01-01T00:00:00.000Z',
};

// La cible en mois vient de la ligne du matelas, que GET /profile relit : trois mois,
// les mêmes des deux côtés.
const PROFILE: ProfileData = {
  risk: { score: 40, byClass: [] },
  monthlyExpenses: 750,
  loanMonthly: 0,
  situation: { pro: 'cdi', targetMonthsOverride: 3 },
};

const INSIGHTS = { smicNetMonthly: 1400, cards: [] };

function serve(goals: GoalsResponse, accounts: AccountRow[] = ACCOUNTS) {
  get.mockImplementation((p: string) =>
    Promise.resolve(
      (p === '/goals'
        ? goals
        : p === '/profile'
          ? PROFILE
          : p === '/accounts'
            ? accounts
            : INSIGHTS) as unknown,
    ),
  );
}

function mount(node: React.ReactNode, path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

/** react-query answers a macrotask after the promise, and these screens run three queries. */
const settled = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  });

beforeEach(async () => {
  await act(() => i18n.changeLanguage('fr'));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('La couverture du matelas, sur les deux écrans', () => {
  it('annonce les mêmes mois dans la tuile Synthèse et sur /objectifs/matelas', async () => {
    serve({ cushion: CUSHION, goals: [] });

    mount(<InsightsGrid />);
    await settled();
    // 49 638 / 750 : le compte que le lecteur a désigné, à la virgule française près.
    expect(screen.getByText('66,2 mois de charges couverts')).toBeTruthy();
    // 74 617 / 750, le chiffre des deux comptes réunis, n'apparaît plus nulle part.
    expect(screen.queryByText(/99/)).toBeNull();
    cleanup();

    mount(<Goals />, '/objectifs/matelas');
    await settled();
    expect(screen.getByText('Matelas de sécurité, 66,2 mois sur 3 couverts')).toBeTruthy();
  });

  it('invite à renseigner le matelas plutôt que de compter les liquidités', async () => {
    serve({ cushion: null, goals: [] });

    mount(<InsightsGrid />);
    await settled();

    const invite = screen.getByText(
      'Renseignez votre matelas de sécurité pour connaître votre couverture.',
    );
    // L'invitation mène à la page qui la lève, et aucun chiffre n'est avancé.
    expect(invite.closest('a')?.getAttribute('href')).toBe('/objectifs/matelas');
    expect(screen.queryByText(/mois de charges couverts/)).toBeNull();
  });

  it('dit qu un compte lié a disparu au lieu de compter zéro mois', async () => {
    serve({ cushion: { ...CUSHION, accountIds: ['acc-efface'] }, goals: [] });

    mount(<InsightsGrid />);
    await settled();
    expect(
      screen.getByText("Le compte qui finançait votre matelas n'existe plus : liez-en un autre."),
    ).toBeTruthy();
    // Zéro mois serait une affirmation sur l'argent du lecteur, et le lien seul a disparu.
    expect(screen.queryByText(/0,0 mois/)).toBeNull();
    cleanup();

    mount(<Goals />, '/objectifs/matelas');
    await settled();
    expect(screen.getByText(/Le compte qui le finançait n'existe plus/)).toBeTruthy();
    expect(screen.queryByText(/mois sur 3 couverts/)).toBeNull();
  });

  it('reste muette sur la couverture tant que le matelas ne nomme aucun compte', async () => {
    serve({ cushion: { ...CUSHION, accountIds: [] }, goals: [] });

    mount(<InsightsGrid />);
    await settled();
    expect(
      screen.getByText(
        'Liez un compte à votre matelas de sécurité pour connaître votre couverture.',
      ),
    ).toBeTruthy();
  });
});
