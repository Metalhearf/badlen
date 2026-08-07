import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { installLocalStorage } from '../test/localStorage';
import type { AccountRow } from '../lib/accounts';
import type { GoalsResponse } from '../lib/goals';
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

const PROFILE: ProfileData = {
  risk: {
    score: 62,
    byClass: [
      { assetClass: 'equities', pct: 70 },
      { assetClass: 'cash', pct: 30 },
    ],
  },
  monthlyExpenses: 750,
  loanMonthly: 0,
  situation: { pro: 'cdi' },
};

const GOALS: GoalsResponse = { cushion: null, goals: [] };
const ACCOUNTS: AccountRow[] = [];
const INSIGHTS = { smicNetMonthly: 1400, cards: [] };

function serve() {
  get.mockImplementation((p: string) =>
    Promise.resolve(
      (p === '/goals'
        ? GOALS
        : p === '/profile'
          ? PROFILE
          : p === '/accounts'
            ? ACCOUNTS
            : INSIGHTS) as unknown,
    ),
  );
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <InsightsGrid />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** react-query answers a macrotask after the promise, and this grid runs four queries. */
const settled = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  });

beforeEach(async () => {
  await act(() => i18n.changeLanguage('fr'));
  serve();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * Ce que la marque d'information du profil de risque doit dire, et ce qu'elle ne doit
 * pas dire.
 *
 * La tuile classe le lecteur sur 100 et sur quatre bandes. Le classement se justifie,
 * c'est de l'arithmétique et elle est ici en entier. Le rang, lui, ne se justifie pas :
 * offensif n'est pas pire que prudent, tout dépend de l'horizon et de la baisse que la
 * personne supporte de voir, et `settings:about.disclaimer` dit déjà que ce produit ne
 * conseille pas. Une phrase qui hiérarchiserait les bandes rentrerait donc en conflit
 * avec l'avertissement du produit lui-même, ce que rien d'autre ne surveille.
 */
describe('la marque dinformation du profil de risque', () => {
  it('dit le calcul, ses poids et ses quatre bandes', async () => {
    mount();
    await settled();

    const mark = screen.getByRole('img', { name: /Le score va de 0 à 100/ });
    expect(mark.closest('p')?.textContent).toContain('Profil de risque');

    act(() => mark.focus());
    const card = screen.getByRole('tooltip');

    // Les poids réels de RISK_WEIGHT, côté API, aux deux extrémités et au milieu.
    expect(card.textContent).toContain('Liquidités 0');
    expect(card.textContent).toContain('Actions / ETF 85');
    expect(card.textContent).toContain('Crypto 100');
    // Les quatre seuils de `riskBand`, avec le nom que la tuile affiche.
    for (const band of ['Prudent', 'Équilibré', 'Dynamique', 'Offensif']) {
      expect(card.textContent).toContain(band);
    }
    expect(card.textContent).toContain('Moins de 25');
    expect(card.textContent).toContain('75 et plus');
  });

  it('ne hierarchise aucune bande et ne conseille pas', async () => {
    mount();
    await settled();

    const mark = screen.getByRole('img', { name: /Le score va de 0 à 100/ });
    act(() => mark.focus());
    const text = screen.getByRole('tooltip').textContent ?? '';

    expect(text).toContain("Aucune bande ne vaut mieux qu'une autre");
    expect(text).toContain("n'est pas un conseil en investissement");
    // Les mots par lesquels un jugement passerait. « bon » est absent de la liste : la
    // phrase qui renvoie le lecteur à son horizon dit « convient », et un adjectif
    // rendu sur la bande elle-même serait l'un de ceux-ci.
    expect(text).not.toMatch(/meilleur|idéal|recommand|conseillé|préférable|à éviter/i);
  });

  it('dit la meme chose en anglais', async () => {
    await act(() => i18n.changeLanguage('en'));
    mount();
    await settled();

    const mark = screen.getByRole('img', { name: /The score runs from 0 to 100/ });
    act(() => mark.focus());
    const text = screen.getByRole('tooltip').textContent ?? '';
    expect(text).toContain('Equities / ETFs 85');
    expect(text).toContain('No band is better than another');
    await act(() => i18n.changeLanguage('fr'));
  });
});
