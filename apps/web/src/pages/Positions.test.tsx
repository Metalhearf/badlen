import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';
import { PREF_LANG_KEY } from '../lib/prefs';

installLocalStorage();

const get = vi.fn();
const patch = vi.fn();

class FakeApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

vi.mock('../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: vi.fn(),
    patch: (path: string, body?: unknown) => patch(path, body),
    del: vi.fn(),
  },
  ApiError: FakeApiError,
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
  /** Whether the two figures below come from the line's dated lots or from the form. */
  quantityFromLots: boolean;
  costBasis: number | null;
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

/** A dated order, as the answer carries it. Not a cash transaction. */
interface FixtureMovement {
  date: string;
  side: 'buy' | 'sell';
  name: string | null;
  accountName: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

interface Fixture {
  summary: { unrealized: number; realized: number | null; total: number | null };
  positions: FixtureRow[];
  movements: FixtureMovement[];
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
        quantityFromLots: false,
        costBasis: 1000,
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
    // Empty by default, which is the state most readers are in: nothing in the
    // product writes a lot. The two tests about the list say otherwise explicitly.
    movements: [],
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
      {/* A memory router, because the book with no line at all answers with a link
          to the add forms. Everything below feeds the view real lines, so the tests
          themselves never take that branch. */}
      <MemoryRouter>
        <PositionsView />
      </MemoryRouter>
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
    await screen.findByText('Vos lignes');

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
    await screen.findByText('Vos lignes');

    expect(tile('Plus-value réalisée')).toContain('+0,00 €');
    expect(tile('Plus-value réalisée')).toContain('Depuis les ventes datées (coût moyen).');
    expect(tile('Plus-value totale')).toContain('+500,00 €');
    expect(screen.queryByText(/Aucun lot daté d'achat/)).toBeNull();
  });

  it('dit la meme chose en anglais', async () => {
    await i18n.changeLanguage('en');
    get.mockResolvedValue(payload({ unrealized: 500, realized: null, total: null }));
    renderPage();
    await screen.findByText('Your holdings');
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
    await screen.findByText('Vos lignes');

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
    await screen.findByText('Vos lignes');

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
    await screen.findByText('Vos lignes');

    expect(screen.getByText('Sans valeur, déclaré')).toBeTruthy();
    expect(screen.queryByText('Cours indisponible')).toBeNull();
    // The value is a figure and not a dash: the amount is known, it is nothing.
    const row = screen.getByText('Sans valeur, déclaré').closest('tr')!;
    expect(row.textContent?.replace(/\s/g, ' ')).toContain('0,00 €');
    // And nothing tells the reader the total is incomplete, because it is not.
    expect(screen.queryByText(/n'est pas comptée dans ce total/)).toBeNull();
  });

  /**
   * The movements list. It is empty for every reader who has typed no lot yet, so the
   * empty state is what most of them will see of it first and it has to carry its own
   * reason — which is no longer "nothing here can record one" but "here is where you
   * record one", since the lot table of a line now takes them.
   */
  it('dit pourquoi la liste des mouvements est vide, ou les saisir et ou sont les especes', async () => {
    get.mockResolvedValue(payload({ unrealized: 500, realized: null, total: null }));
    renderPage();
    await screen.findByText('Derniers mouvements');

    expect(screen.getByText('Aucun mouvement enregistré.')).toBeTruthy();
    // The reason, and the way out of it: a line of the table above, and its lots.
    expect(screen.getByText(/ouvrez une ligne du tableau ci-dessus/)).toBeTruthy();
    // And the other notion, named rather than silently absent.
    expect(screen.getByText(/mouvements d'espèces sur un compte/)).toBeTruthy();
  });

  it('liste les ordres dates avec leur sens, leur ligne et leur compte', async () => {
    const data = payload({ unrealized: 500, realized: 0, total: 500 });
    data.movements = [
      {
        date: '2026-07-15',
        side: 'sell',
        name: 'Air Liquide',
        accountName: 'PEA',
        quantity: 3,
        unitPrice: 150,
        amount: 450,
      },
      {
        date: '2026-06-01',
        side: 'buy',
        name: null,
        accountName: 'CTO',
        quantity: 2,
        unitPrice: 100,
        amount: 200,
      },
    ];
    get.mockResolvedValue(data);
    renderPage();
    await screen.findByText('Derniers mouvements');

    const sell = screen.getByText('Air Liquide').closest('tr')!;
    expect(sell.textContent?.replace(/\s/g, ' ')).toContain('Vente');
    expect(sell.textContent?.replace(/\s/g, ' ')).toContain('PEA');
    expect(sell.textContent?.replace(/\s/g, ' ')).toContain('450,00 €');
    // A lot that resolved to no security is still a movement, and it is named.
    expect(screen.getByText('Ligne non identifiée')).toBeTruthy();
    expect(screen.queryByText('Aucun mouvement enregistré.')).toBeNull();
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
    await screen.findByText('Your holdings');
    expect(screen.getByText('Worth nothing, declared')).toBeTruthy();
    await i18n.changeLanguage('fr');
  });
});

/**
 * Correcting a quantity, walked from the table to the figure at the top of the page.
 *
 * The latent gain is a subtraction between what the line is worth and what it cost, so
 * a quantity divided by ten with the amount invested left alone did not produce a small
 * inaccuracy: it produced a loss of thirteen thousand euros that never happened, in the
 * first place the reader looks. The unit tests of the form prove the box gets filled in;
 * this one proves the figure that motivated it.
 *
 * The store below is the API reduced to what makes that figure: two stored columns and
 * the subtraction over them. Nothing is asserted about the form here beyond going
 * through it the way a reader does.
 */
function correctableLine() {
  // Ten units really bought for 1 500 EUR, typed with one zero too many on both: the
  // quantity and the amount agree with each other and are both ten times too big, which
  // is exactly the state where correcting only one of them breaks the page.
  const stored = { quantity: '100', costBasis: '15000.00' as string | null };
  const PRICE = 200;

  const answer = () => {
    const quantity = Number(stored.quantity);
    const costBasis = stored.costBasis === null ? null : Number(stored.costBasis);
    const value = quantity * PRICE;
    const gainAbs = costBasis === null ? null : value - costBasis;
    return {
      summary: { unrealized: gainAbs ?? 0, realized: null, total: null },
      positions: [
        {
          id: 'h1',
          name: 'Amundi MSCI World',
          ticker: 'CW8',
          isin: 'LU1681043599',
          kind: 'etf',
          accountId: 'acc-1',
          accountName: 'PEA',
          accountType: 'pea',
          accountOpenedAt: null,
          quantity,
          quantityFromLots: false,
          costBasis,
          costBasisUnit: costBasis === null ? null : costBasis / quantity,
          price: PRICE,
          value,
          priceDate: '2026-07-31',
          worthlessAt: null,
          quoteCurrency: null,
          weight: 100,
          gainAbs,
          gainPct: gainAbs === null || costBasis === null ? null : (gainAbs / costBasis) * 100,
          feesTotal: null,
          spark: [value, value],
          editable: {
            quantity: stored.quantity,
            costBasis: stored.costBasis,
            feesTotal: null,
            ter: null,
            entryDate: null,
          },
        },
      ],
      movements: [],
      pricing: { pricedHoldings: 1, unpricedHoldings: 0, asOf: '2026-07-31', foreignCurrency: [] },
    };
  };

  // The three reads the detail of a line makes: the page itself, the line's history and
  // lots, and the composition of a fund, which this line has none of.
  get.mockImplementation((path: string) => {
    if (path === '/positions') return Promise.resolve(answer());
    if (path.endsWith('/composition')) return Promise.resolve(null);
    return Promise.resolve({ history: [], lots: [] });
  });
  patch.mockImplementation((_path: string, body: Record<string, string | null>) => {
    if (typeof body.quantity === 'string') stored.quantity = body.quantity;
    if ('costBasis' in body) stored.costBasis = body.costBasis;
    return Promise.resolve({});
  });
  return stored;
}

/** Open the line's detail, correct the quantity, save. What a reader does. */
async function correctQuantityTo(quantity: string, thenAmount?: string) {
  // The name also appears in the diversification card under the table, and only the
  // row opens the detail.
  const row = screen.getAllByText('Amundi MSCI World').find((el) => el.closest('tr') !== null)!;
  await act(async () => {
    row.click();
  });
  fireEvent.change(screen.getByLabelText(/quantité/i), { target: { value: quantity } });
  if (thenAmount !== undefined) {
    fireEvent.change(screen.getByLabelText(/montant investi/i), { target: { value: thenAmount } });
  }
  await act(async () => {
    screen.getByRole('button', { name: /enregistrer/i }).click();
  });
}

describe('une quantite corrigee et la plus-value qui se lit au-dessus', () => {
  it('ne laisse plus une fausse perte apres une correction de quantite seule', async () => {
    const stored = correctableLine();
    renderPage();
    await screen.findByText('Vos lignes');
    // The line as it was typed: a hundred units at 200, bought for 15 000.
    expect(tile('Plus-value latente')).toContain('+5 000,00 €');

    await correctQuantityTo('10');

    // The amount invested went with the quantity, so the cost per unit is untouched
    // and the figure the reader came for is the real one.
    expect(stored).toEqual({ quantity: '10', costBasis: '1500.00' });
    await waitFor(() => expect(tile('Plus-value latente')).toContain('+500,00 €'));
    expect(tile('Plus-value latente')).not.toContain('-13 000,00 €');
  });

  /**
   * The same walk, with the reader typing over the offered amount. The figure that comes
   * out is the one the old form produced by accident, and it is right to produce it here:
   * they said the 15 000 was correct, and nothing may quietly disagree.
   */
  it('obeit au montant reecrit, meme quand il donne une perte', async () => {
    const stored = correctableLine();
    renderPage();
    await screen.findByText('Vos lignes');

    await correctQuantityTo('10', '15000.00');

    expect(stored).toEqual({ quantity: '10', costBasis: '15000.00' });
    await waitFor(() => expect(tile('Plus-value latente')).toContain('-13 000,00 €'));
  });
});

/**
 * The share of the biggest line is a percentage a reader meets on the page, and it
 * used to be spelled `w.toFixed(1).replace('.', ',')`: a comma forced on every
 * reader, which is right in French by accident and wrong in English on purpose.
 * It goes through the locale-aware formatter now, so the punctuation follows the
 * language the way the euro amounts beside it already do.
 *
 * The figures read the stored preference rather than i18next (`lib/format` is
 * imported by i18next itself), so switching language here means writing both.
 */
describe('la ponctuation du pourcentage suit la langue', () => {
  async function useLang(lang: 'fr' | 'en') {
    localStorage.setItem(PREF_LANG_KEY, lang);
    await i18n.changeLanguage(lang);
  }

  afterEach(async () => {
    localStorage.removeItem(PREF_LANG_KEY);
    await i18n.changeLanguage('fr');
  });

  it('ecrit la virgule en francais', async () => {
    await useLang('fr');
    get.mockResolvedValue(payload({ unrealized: 500, realized: 0, total: 500 }));
    renderPage();
    await screen.findByText('Vos lignes');
    expect(tile('Diversification')).toContain('100,0 %');
  });

  it('garde le point en anglais', async () => {
    await useLang('en');
    get.mockResolvedValue(payload({ unrealized: 500, realized: 0, total: 500 }));
    renderPage();
    await screen.findByText('Your holdings');
    expect(tile('Diversification')).toContain('100.0 %');
  });
});

/**
 * Les taux qui produisent le montant d'impôt, et où ils se lisent.
 *
 * Ils fermaient la carte en petit gris : le plus gros bloc de la carte, et le moins lu.
 * Ils sont maintenant derrière la marque d'information de la première tuile. Un bloc
 * caché derrière une marque que personne ne peut atteindre serait pire que le
 * paragraphe, donc les deux moitiés sont vérifiées ici : le texte a quitté la carte,
 * et le clavier seul le fait revenir.
 */
describe('la note fiscale derriere sa marque dinformation', () => {
  const NOTE = /Estimation simplifiée sur les plus-values latentes positives/;

  it('a quitte le bas de carte pour le chiffre quelle explique', async () => {
    get.mockResolvedValue(payload({ unrealized: 500, realized: 0, total: 500 }));
    renderPage();
    await screen.findByText('Vos lignes');

    // Plus une ligne de texte en clair sur la carte.
    expect(screen.queryByText(NOTE)).toBeNull();

    // La marque porte le texte comme nom, donc un lecteur d'écran l'annonce, et elle
    // est posée sur « Si vente aujourd'hui » : le montant auquel les taux s'appliquent
    // en entier, les deux autres tuiles étant ce calcul moins la part d'impôt.
    const mark = screen.getByRole('img', { name: NOTE });
    expect(mark.closest('p')?.textContent).toContain('Si vente aujourd');
  });

  it('souvre au clavier seul', async () => {
    get.mockResolvedValue(payload({ unrealized: 500, realized: 0, total: 500 }));
    renderPage();
    await screen.findByText('Vos lignes');

    const mark = screen.getByRole('img', { name: NOTE });
    expect(mark.getAttribute('tabindex')).toBe('0');
    act(() => mark.focus());

    const card = screen.getByRole('tooltip');
    expect(card.textContent).toContain('18,6% pour le PEA');
    expect(card.textContent).toContain("17,2% pour l'assurance-vie");
  });
});
