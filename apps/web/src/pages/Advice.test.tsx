import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';
import { amountsOnScreen } from '../test/text';

installLocalStorage();

const { get } = await import('../test/doubles/api');

const { Advice } = await import('./Advice');
const { PrivacyProvider } = await import('../lib/privacy');
const { adoptServerPreferences, clearPreferences } = await import('../lib/preferences');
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
    <PrivacyProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Advice />
        </MemoryRouter>
      </QueryClientProvider>
    </PrivacyProvider>,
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
  clearPreferences();
  get.mockReset();
});

afterAll(() => {
  vi.useRealTimers();
});

describe('Advice: the delay beside the date', () => {
  it('says the date and how long that is, without replacing one with the other', async () => {
    get.mockResolvedValue(taxCard('2027-08-01'));
    readerIsOn(2026, 4, 1);
    renderPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await settle();

    // The figure the owner asked for, beside the date they were left to subtract from.
    expect(screen.getByText('01/08/2027')).toBeTruthy();
    expect(screen.getByText('Dans 487 jours')).toBeTruthy();
  });

  it('says one day less the next day, on the answer already cached', async () => {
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

  it('names every edge case rather than counting zero days', async () => {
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

  it('counts in English when the page is in English', async () => {
    await i18n.changeLanguage('en');
    get.mockResolvedValue(taxCard('2027-08-01'));
    readerIsOn(2026, 4, 1);
    renderPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await settle();
    expect(screen.getByText('In 487 days')).toBeTruthy();
  });

  it('attaches no delay to a piece of advice that counts days towards nothing', async () => {
    get.mockResolvedValue(taxCard('2027-08-01', { deadline: null, metric: '70,0 %' }));
    readerIsOn(2026, 4, 1);
    renderPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await settle();

    expect(screen.getByText('70,0 %')).toBeTruthy();
    expect(screen.queryByText(/^Dans /)).toBeNull();
  });
});

/**
 * The severity filter, and what the page says once it holds nothing.
 *
 * The three levels are the ones the API already sends. What is proved here is that the
 * chips count what the list holds, that unticking one takes exactly its cards away, and
 * above all that a reader left with nothing reads a sentence rather than a blank page.
 */
describe('Advice: the filter by level', () => {
  const threeLevels = {
    score: 72,
    recommendations: [
      {
        id: 'diversification',
        category: 'diversification',
        severity: 'warning',
        title: 'Concentration élevée',
        detail: 'Mappemonde Actions pèse 70,7 % de vos positions investies.',
        metric: '70,7 %',
        subject: { kind: 'account', id: 'pea-1', category: 'investissement' },
        deadline: null,
      },
      {
        id: 'cap-pea-1',
        category: 'caps',
        severity: 'info',
        title: 'Plafond de versements atteint',
        detail: 'Vous avez déclaré 150 000,00 € versés sur PEA Toucan.',
        metric: '100 %',
        subject: { kind: 'account', id: 'pea-1', category: 'investissement' },
        deadline: null,
      },
      {
        id: 'crypto',
        category: 'crypto',
        severity: 'good',
        title: 'Exposition crypto mesurée',
        detail: 'La crypto reste sous 5 % de vos actifs.',
        metric: '3,1 %',
        subject: { kind: 'accountCategory', key: 'crypto' },
        deadline: null,
      },
    ],
  };

  const show = async () => {
    get.mockResolvedValue(threeLevels);
    readerIsOn(2026, 4, 1);
    renderPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await settle();
  };

  beforeEach(async () => {
    await i18n.changeLanguage('fr');
  });

  it('counts the cards each level holds', async () => {
    await show();
    const chips = screen.getAllByRole('button', { pressed: true });
    expect(chips.map((c) => c.textContent)).toEqual(['Attention1', 'Information1', 'Bien1']);
  });

  it('takes away exactly the level the reader unticks', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: /Attention/ }));

    expect(screen.queryByText('Concentration élevée')).toBeNull();
    expect(screen.getByText('Plafond de versements atteint')).toBeTruthy();
    expect(screen.getByText('Exposition crypto mesurée')).toBeTruthy();
    // The count on the chip is what the reader holds, not what is on screen: a chip
    // reading zero the moment it is unticked could not be ticked back on purpose.
    expect(screen.getByRole('button', { name: /Attention/ }).textContent).toBe('Attention1');
  });

  it('says why the list is empty rather than showing nothing', async () => {
    get.mockResolvedValue({
      score: 96,
      recommendations: [threeLevels.recommendations[2]],
    });
    readerIsOn(2026, 4, 1);
    renderPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await settle();

    // A reader who ticks the top level alone and holds no alert: the page has to answer
    // that, and "Tout afficher" has to bring the rest back.
    fireEvent.click(screen.getByRole('button', { name: /Information/ }));
    fireEvent.click(screen.getByRole('button', { name: /Bien/ }));
    expect(screen.getByText('Aucun conseil dans ce filtre')).toBeTruthy();
    expect(screen.queryByText('Exposition crypto mesurée')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
    expect(screen.getByText('Exposition crypto mesurée')).toBeTruthy();
  });

  it('answers a reader who has unticked every level', async () => {
    await show();
    for (const name of [/Attention/, /Information/, /Bien/]) {
      fireEvent.click(screen.getByRole('button', { name }));
    }
    expect(screen.getByText('Aucun niveau coché')).toBeTruthy();
  });
});

/**
 * The link to the thing a card is about.
 *
 * Its address is built here and not by the API: what travels is the thing (`subject`),
 * and where that thing is looked at is the web app's business.
 */
describe('Advice: opening what a card is about', () => {
  const card = (over: Record<string, unknown>) => ({
    score: 80,
    recommendations: [
      {
        id: 'card-1',
        category: 'tax',
        severity: 'info',
        title: 'Assurance-vie : maturité fiscale à venir',
        detail: 'Ouvert le 01/08/2019.',
        metric: null,
        subject: null,
        deadline: null,
        ...over,
      },
    ],
  });

  const href = async (over: Record<string, unknown>) => {
    get.mockResolvedValue(card(over));
    readerIsOn(2026, 4, 1);
    renderPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await settle();
    return screen.queryByRole('link');
  };

  beforeEach(async () => {
    await i18n.changeLanguage('fr');
  });

  it('opens the account a dated wrapper card names', async () => {
    const link = await href({
      subject: { kind: 'account', id: 'av-1', category: 'investissement' },
    });
    expect(link?.getAttribute('href')).toBe('/investissement/compte/av-1');
    expect(link?.textContent).toContain('Voir le compte');
  });

  it('opens the settings tab for the ceiling on payments, where that figure lives', async () => {
    const link = await href({
      category: 'caps',
      subject: { kind: 'account', id: 'pea-1', category: 'investissement' },
    });
    expect(link?.getAttribute('href')).toBe('/investissement/compte/pea-1/reglages');
  });

  it('opens the cushion, the category and the fees page', async () => {
    expect((await href({ subject: { kind: 'cushion' } }))?.getAttribute('href')).toBe(
      '/objectifs/matelas',
    );
    cleanup();
    expect((await href({ subject: { kind: 'fees' } }))?.getAttribute('href')).toBe('/frais');
    cleanup();
    const category = await href({ subject: { kind: 'accountCategory', key: 'crypto' } });
    expect(category?.getAttribute('href')).toBe('/crypto');
    expect(category?.textContent).toContain('Crypto');
  });

  it('draws no link on a card about the portfolio at large', async () => {
    // Regularity counts twelve months of buying across everything the reader holds. A
    // link would have to land on an approximation of that, which is worse than none.
    expect(await href({ subject: null })).toBeNull();
  });
});

/** A card whose figure and whose sentence both carry the same amount, the way the API writes them. */
const FEES_CARD = {
  score: 85,
  recommendations: [
    {
      id: 'fees-1',
      category: 'fees',
      severity: 'warning',
      title: 'Frais de gestion',
      detail: 'Vous avez payé 338,75 € de frais cumulés, soit 0,4 % de votre portefeuille investi.',
      metric: '338,75 €',
      deadline: null,
    },
  ],
};

/**
 * Both strings on a recommendation are written by the API and posted here as they are, so
 * the switch has to apply where the text lands rather than upstream in the answer, which
 * the page also reads for other things.
 */
describe('Advice with the switch on', () => {
  it('draws no amount anywhere on the page', async () => {
    adoptServerPreferences({ amountsHidden: true });
    get.mockResolvedValue(FEES_CARD);
    renderPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await settle();

    expect(amountsOnScreen()).toEqual([]);
    // The sentence stays a sentence: only the figure in it goes.
    expect(screen.getByText(/de frais cumulés/)).toBeTruthy();
    // A percentage is not an amount, and the mode lets it through by construction.
    expect(screen.getByText(/0,4 %/)).toBeTruthy();
  });

  it('draws both figures again with the switch off', async () => {
    get.mockResolvedValue(FEES_CARD);
    renderPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await settle();

    expect(amountsOnScreen()).toEqual(['338,75 €', '338,75 €']);
  });
});
