import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { installLocalStorage } from '../test/localStorage';
import type { AccountRow } from '../lib/accounts';
import type { Goal, GoalsResponse } from '../lib/goals';
import type { ProfileData } from '../lib/profile';

installLocalStorage();

const { get } = await import('../test/doubles/api');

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
 * Two liquid accounts, only one of which funds the cushion.
 *
 * This is the exact shape where the two screens diverge: the page divides by the linked
 * account, the tile divides by both, and the reader was asked to name one of the two.
 */
const ACCOUNTS = [
  account('acc-pelican', 'Banque du Toucan', 'checking', '18540.00'),
  account('acc-livret', 'Livret A', 'savings', '9300.00'),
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

// The target in months comes from the cushion row, which GET /profile reads back: the
// same figure on both sides.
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
            : p.startsWith('/budget')
              ? { recurring: [] }
              : INSIGHTS) as unknown,
    ),
  );
}

function mount(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{node}</MemoryRouter>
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

describe('the cushion coverage, on both screens', () => {
  it('announces the same months on the Synthèse tile and on the cushion page', async () => {
    serve({ cushion: CUSHION, goals: [] });

    mount(<InsightsGrid />);
    await settled();
    // The account the reader named, down to the French decimal comma.
    expect(screen.getByText('24,7 mois de dépenses couverts')).toBeTruthy();
    // The figure of both accounts together appears nowhere at all.
    expect(screen.queryByText(/37,1/)).toBeNull();
    cleanup();

    mount(<Goals />);
    await settled();
    expect(screen.getByText('Matelas de sécurité, 24,7 mois couverts pour 3 visés')).toBeTruthy();
  });

  it('invites the reader to state the cushion rather than counting every liquid euro', async () => {
    serve({ cushion: null, goals: [] });

    mount(<InsightsGrid />);
    await settled();

    const invite = screen.getByText(
      'Renseignez votre matelas de sécurité pour connaître votre couverture.',
    );
    // The invitation leads to the band that answers it, and no figure is put forward.
    expect(invite.closest('a')?.getAttribute('href')).toBe('/objectifs#matelas');
    expect(screen.queryByText(/mois de dépenses couverts/)).toBeNull();
  });

  it('says a linked account is gone rather than counting zero months', async () => {
    serve({ cushion: { ...CUSHION, accountIds: ['acc-efface'] }, goals: [] });

    mount(<InsightsGrid />);
    await settled();
    expect(
      screen.getByText("Le compte qui finançait votre matelas n'existe plus : liez-en un autre."),
    ).toBeTruthy();
    // Zero months would be a statement about the reader's money, only the link being gone.
    expect(screen.queryByText(/0,0 mois/)).toBeNull();
    cleanup();

    mount(<Goals />);
    await settled();
    expect(screen.getByText(/Le compte qui le finançait n'existe plus/)).toBeTruthy();
    expect(screen.queryByText(/mois couverts pour 3 visés/)).toBeNull();
  });

  it('stays quiet about the coverage while the cushion names no account', async () => {
    serve({ cushion: { ...CUSHION, accountIds: [] }, goals: [] });

    mount(<InsightsGrid />);
    await settled();
    const link = screen.getByText(
      'Liez un compte à votre matelas de sécurité pour connaître votre couverture.',
    );
    expect(link).toBeTruthy();
    // The arrow is what says the sentence leads to another page.
    expect(link.querySelector('svg')).not.toBeNull();
  });
});
