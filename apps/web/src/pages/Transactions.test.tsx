import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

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

const { Transactions } = await import('./Transactions');
const i18n = (await import('../i18n')).default;

/**
 * How many rows the fake route below hands over per page.
 *
 * Deliberately not `TRANSACTIONS_PAGE_SIZE`: the browser no longer knows that number and
 * has no business knowing it. It asks for a page, is told a `total`, and follows the id of
 * the last row it holds; the size of the slice is the server's decision alone, and
 * `paging.test.ts` is where it is held to it. Small here because a jsdom table of two
 * hundred rows, each carrying a combo box, costs seconds to build and buys nothing.
 */
const PAGE = 25;

/** `n` operations, dated backwards from a fixed day so nothing here reads a clock. */
function rows(n: number, notes: Record<number, string> = {}) {
  return Array.from({ length: n }, (_, i) => ({
    id: `t${i}`,
    note: notes[i] ?? null,
    date: `2026-07-${String((i % 28) + 1).padStart(2, '0')}`,
    amount: '-12.00',
    currency: 'EUR',
    label: `Opération ${i}`,
    type: null,
    fee: null,
    tax: null,
    accountId: 'a1',
    accountName: 'Compte courant',
    categoryId: null,
    categoryName: null,
  }));
}

/**
 * A two-level taxonomy, which is the shape the default tree has: parents that mean
 * something alone, and children that do not.
 */
const CATEGORIES = [
  { id: 'c-food', name: 'Alimentation', parentId: null },
  { id: 'c-home', name: 'Logement', parentId: null },
  { id: 'c-water', name: 'Eau', parentId: 'c-home' },
  { id: 'c-insurance', name: 'Assurance', parentId: 'c-home' },
];

/** The route, paging the way the real one does: each page resumes behind the id it names. */
function answer(total: number, notes: Record<number, string> = {}) {
  const all = rows(total, notes);
  get.mockImplementation((path: string) => {
    if (path === '/categories') return Promise.resolve(CATEGORIES);
    if (path === '/accounts') return Promise.resolve([]);
    if (path.startsWith('/transactions')) {
      const after = /[?&]after=([^&]*)/.exec(path)?.[1];
      const from = after ? all.findIndex((r) => r.id === after) + 1 : 0;
      return Promise.resolve({ rows: all.slice(from, from + PAGE), total });
    }
    return Promise.resolve([]);
  });
}

/**
 * The count beside the title. Anchored on the whole string rather than on a word, because
 * `Assurance` is a category of the default tree and a loose `/sur/` matched its option too.
 */
const count = () => screen.getByText(/^\d+ (chargées|sur \d+)$/).textContent;
const loadMore = () => screen.queryByRole('button', { name: /Charger les suivantes/ });

/** Asks for the next page and waits for it to be on screen. */
async function clickMore() {
  const before = screen.getAllByRole('row').length;
  await act(async () => {
    loadMore()!.click();
  });
  await waitFor(() => expect(screen.getAllByRole('row').length).toBeGreaterThan(before));
}

async function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <Transactions />
    </QueryClientProvider>,
  );
  await screen.findByRole('table');
  return view;
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * The count beside the title used to be `{txs.length}` and nothing else, which is the
 * size of what one request brought back. On an account holding more operations than a
 * request carries, that number was the cap, printed as if it were the total: 200 shown to
 * a reader who owned 5304, with nothing on screen saying the two were different numbers.
 *
 * The list is still read a page at a time, deliberately. What changed is that the page says
 * which of the two numbers it is showing, and that the reader can ask for the rest.
 */
describe('le compte des operations', () => {
  it('nomme ce qu il compte, plutot que de poser un nombre nu', async () => {
    answer(3);
    await renderPage();

    expect(count()).toBe('3 chargées');
  });

  it('distingue ce qui est charge de ce qui existe', async () => {
    answer(60);
    await renderPage();

    expect(count()).toBe('25 sur 60');
    expect(screen.getAllByRole('row')).toHaveLength(PAGE);
  });

  it('ne propose pas de suite quand la liste est entiere', async () => {
    answer(PAGE - 1);
    await renderPage();

    expect(loadMore()).toBeNull();
  });
});

describe('le chargement progressif', () => {
  it('propose la suite en disant combien il en reste', async () => {
    answer(60);
    await renderPage();

    expect(loadMore()!.textContent).toBe('Charger les suivantes (35 restantes)');
  });

  it('ajoute la page suivante sous celles deja lues, sans les rejouer', async () => {
    answer(60);
    await renderPage();

    await clickMore();

    expect(count()).toBe('50 sur 60');
    expect(screen.getAllByRole('row')).toHaveLength(50);
    // The second request resumed behind the last row of the first, rather than asking for
    // the first page a second time.
    expect(get).toHaveBeenCalledWith(`/transactions?after=t${PAGE - 1}`);
  });

  /**
   * The point of the whole exercise: a reader can reach every operation they own, and once
   * they have, the page says so with one number instead of two and stops offering more.
   */
  it('descend jusqu a la derniere operation, puis se tait', async () => {
    answer(60);
    await renderPage();

    while (loadMore()) await clickMore();

    expect(count()).toBe('60 chargées');
    expect(screen.getAllByRole('row')).toHaveLength(60);
    expect(get).toHaveBeenCalledTimes(5);
  });
});

/**
 * The annotation a reader writes on one line. It is the only thing on the row a bank never
 * supplies, and the whole point of it is that it costs nothing when there is none: no empty
 * box, no placeholder line, nothing added to the rows that carry no note.
 */
describe('la note libre', () => {
  const noted = () => screen.getByText('Diner avec Camille');

  it("n'occupe rien du tout sur les lignes qui n'en portent pas", async () => {
    answer(5);
    await renderPage();

    expect(screen.queryAllByRole('textbox')).toEqual([]);
    // One button per row opens a note, and it lives in the group the row already had.
    expect(screen.getAllByRole('button', { name: /^Ajouter une note à/ })).toHaveLength(5);
  });

  it('se lit dans la ligne quand elle existe', async () => {
    answer(5, { 2: 'Diner avec Camille' });
    await renderPage();

    expect(noted()).toBeTruthy();
    // And the row that carries one offers to correct it rather than to start one.
    expect(screen.getAllByRole('button', { name: /^Ajouter une note à/ })).toHaveLength(4);
    expect(screen.getAllByRole('button', { name: /^Modifier la note de/ })).toHaveLength(1);
  });

  it("s'ecrit sans quitter la page, et repart vers la bonne operation", async () => {
    answer(5);
    patch.mockResolvedValue({});
    await renderPage();

    await act(async () => {
      screen.getAllByRole('button', { name: /^Ajouter une note à/ })[1]!.click();
    });
    const box = screen.getByRole('textbox', { name: /^Note de / });
    await act(async () => {
      const { fireEvent } = await import('@testing-library/react');
      fireEvent.change(box, { target: { value: 'Facture 2026-114' } });
    });
    await act(async () => {
      screen.getByRole('button', { name: 'Enregistrer' }).click();
    });

    expect(patch).toHaveBeenCalledWith('/transactions/t1', { note: 'Facture 2026-114' });
  });

  it('se ferme sur Echap sans rien ecrire', async () => {
    answer(5);
    await renderPage();

    await act(async () => {
      screen.getAllByRole('button', { name: /^Ajouter une note à/ })[0]!.click();
    });
    const { fireEvent } = await import('@testing-library/react');
    await act(async () => {
      fireEvent.keyDown(screen.getByRole('textbox', { name: /^Note de / }), { key: 'Escape' });
    });

    expect(screen.queryAllByRole('textbox')).toEqual([]);
    expect(patch).not.toHaveBeenCalled();
  });

  it('enregistre sur Entree, et va a la ligne sur Maj+Entree', async () => {
    answer(5);
    patch.mockResolvedValue({});
    await renderPage();
    const { fireEvent } = await import('@testing-library/react');

    await act(async () => {
      screen.getAllByRole('button', { name: /^Ajouter une note à/ })[0]!.click();
    });
    const box = screen.getByRole('textbox', { name: /^Note de / });
    await act(async () => {
      fireEvent.change(box, { target: { value: 'Une ligne' } });
      fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
    });
    expect(patch).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.keyDown(box, { key: 'Enter' });
    });
    expect(patch).toHaveBeenCalledWith('/transactions/t0', { note: 'Une ligne' });
  });
});

/**
 * The category picker of a row, which the two-level taxonomy changed under this page: a
 * child listed by its own name reaches the box as a word rather than a category. Held here
 * because this table is one of the three places `categoryOptions` feeds and the only one
 * that repeats the control once per operation.
 */
describe('le selecteur de categorie de la ligne', () => {
  it('nomme chaque enfant par son parent, et laisse les parents seuls', async () => {
    answer(1);
    await renderPage();

    const picker = screen.getByRole('combobox', { name: /^Catégorie de / });
    expect([...picker.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      'Non catégorisé',
      'Alimentation',
      'Logement',
      'Logement > Eau',
      'Logement > Assurance',
    ]);
  });
});
