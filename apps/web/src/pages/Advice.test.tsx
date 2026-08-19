import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();

vi.mock('../lib/api', () => ({
  api: { get: (path: string) => get(path), post: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

const { Advice } = await import('./Advice');
const i18n = (await import('../i18n')).default;

/**
 * The tax card the owner was reading, as the API writes it: a day in `deadline`, and the
 * same day already spelled out in `metric` and in the sentence. The advice engine never
 * writes the delay, so this payload cannot contain one.
 */
function taxCard(deadline: string, over: Record<string, unknown> = {}) {
  const [y, m, d] = deadline.split('-');
  return {
    score: 90,
    recommendations: [
      {
        id: 'tax-av-1',
        category: 'tax',
        severity: 'info',
        title: 'Assurance-vie : maturité fiscale à venir',
        detail: `Ouvert le 01/08/2019, votre assurance-vie atteint le cap fiscal des 8 ans le ${d}/${m}/${y}.`,
        metric: `${d}/${m}/${y}`,
        deadline,
        ...over,
      },
    ],
  };
}

function renderPage(client: QueryClient) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Advice />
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

/**
 * A reader's clock, at noon so the local calendar day is the same one in every zone this
 * suite could run in. Only `Date` is faked: react-query settles over a real macrotask,
 * and faking `setTimeout` with it would leave the page on its skeleton for ever.
 */
function readerIsOn(y: number, m: number, d: number) {
  vi.setSystemTime(new Date(y, m - 1, d, 12, 0));
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  get.mockReset();
});

afterAll(() => {
  vi.useRealTimers();
});

describe("Advice : le délai à côté de l'échéance", () => {
  it('dit la date et dans combien de temps, sans remplacer l une par l autre', async () => {
    get.mockResolvedValue(taxCard('2027-08-01'));
    readerIsOn(2026, 4, 1);
    renderPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await settle();

    // The figure the owner asked for, beside the date they were left to subtract from.
    expect(screen.getByText('01/08/2027')).toBeTruthy();
    expect(screen.getByText('Dans 487 jours')).toBeTruthy();
  });

  it('dit un jour de moins le lendemain, sur la réponse déjà en cache', async () => {
    // The proof that the delay is not part of the answer. `staleTime: Infinity` means the
    // second mount refetches nothing at all: it renders the very response fetched the day
    // before, and the number has to move anyway, because it is counted at render time
    // from the reader's clock and from nothing the payload carries.
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    get.mockResolvedValue(taxCard('2027-08-01'));

    readerIsOn(2026, 4, 1);
    renderPage(client);
    await settle();
    expect(screen.getByText('Dans 487 jours')).toBeTruthy();
    cleanup();

    readerIsOn(2026, 4, 2);
    renderPage(client);
    await settle();
    expect(screen.getByText('Dans 486 jours')).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('nomme chaque cas limite plutôt que de compter zéro jour', async () => {
    // Every rendering the delay can produce, driven by the reader's clock rather than
    // waited out. The past two are unreachable from the advice engine today, since the
    // tax rule switches to its matured wording once the mark is behind the reader; they
    // are rendered here so the next dated advice inherits a sentence and not a minus.
    const cases: [string, string][] = [
      ['2026-04-01', "Aujourd'hui"],
      ['2026-04-02', 'Demain'],
      ['2026-04-03', 'Dans 2 jours'],
      ['2028-12-25', 'Dans 999 jours'],
      ['2028-12-26', 'Dans plus de 2 ans'],
      ['2026-03-31', 'Hier'],
      ['2026-03-28', 'Il y a 4 jours'],
    ];

    for (const [deadline, expected] of cases) {
      readerIsOn(2026, 4, 1);
      get.mockResolvedValue(taxCard(deadline));
      renderPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
      await settle();
      expect(screen.getByText(expected), `${deadline} reads "${expected}"`).toBeTruthy();
      cleanup();
    }
  });

  it('compte en anglais quand la page est en anglais', async () => {
    await i18n.changeLanguage('en');
    try {
      get.mockResolvedValue(taxCard('2027-08-01'));
      readerIsOn(2026, 4, 1);
      renderPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
      await settle();
      expect(screen.getByText('In 487 days')).toBeTruthy();
    } finally {
      await i18n.changeLanguage('fr');
    }
  });

  it('ne colle aucun délai à un conseil qui ne compte les jours vers rien', async () => {
    get.mockResolvedValue(taxCard('2027-08-01', { deadline: null, metric: '70,0 %' }));
    readerIsOn(2026, 4, 1);
    renderPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await settle();

    expect(screen.getByText('70,0 %')).toBeTruthy();
    expect(screen.queryByText(/^Dans /)).toBeNull();
  });
});
