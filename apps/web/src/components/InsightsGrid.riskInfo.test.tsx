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
 * What the risk profile's information mark has to say, and what it must not say.
 *
 * The tile scores the reader out of a hundred and sorts them into four bands. The score is
 * arithmetic and is written out in full. The rank is not: one band is not worse than
 * another, it depends on the horizon and on the fall the person can sit through, and the
 * product's own disclaimer already says it gives no advice. A sentence that ranked the
 * bands would contradict that disclaimer, which nothing else watches.
 */
describe('the information mark of the risk profile', () => {
  it('states the computation, its weights and its four bands', async () => {
    mount();
    await settled();

    const mark = screen.getByRole('img', { name: /Le score va de 0 à 100/ });
    expect(mark.closest('p')?.textContent).toContain('Profil de risque');

    act(() => mark.focus());
    const card = screen.getByRole('tooltip');

    // The real weights of RISK_WEIGHT, on the API side, at both ends and in the middle.
    expect(card.textContent).toContain('Liquidités 0');
    expect(card.textContent).toContain('Actions / ETF 85');
    expect(card.textContent).toContain('Crypto 100');
    // The four thresholds of `riskBand`, with the name the tile shows.
    for (const band of ['Prudent', 'Équilibré', 'Dynamique', 'Offensif']) {
      expect(card.textContent).toContain(band);
    }
    expect(card.textContent).toContain('Moins de 25');
    expect(card.textContent).toContain('75 et plus');
  });

  it('ranks no band and gives no advice', async () => {
    mount();
    await settled();

    const mark = screen.getByRole('img', { name: /Le score va de 0 à 100/ });
    act(() => mark.focus());
    const text = screen.getByRole('tooltip').textContent ?? '';

    expect(text).toContain("Aucune bande ne vaut mieux qu'une autre");
    expect(text).toContain("n'est pas un conseil en investissement");
    // The words a verdict would come through. The sentence that sends the reader back to
    // their horizon says "suits", and an adjective drawn on the band itself would be one
    // of these.
    expect(text).not.toMatch(/meilleur|idéal|recommand|conseillé|préférable|à éviter/i);
  });

  it('says the same thing in English', async () => {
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
