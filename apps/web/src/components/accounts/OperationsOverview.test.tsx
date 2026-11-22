import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { installLocalStorage } from '../../test/localStorage';
import { installMatchMedia } from '../../test/matchMedia';

installLocalStorage();

const { get, post, patch, del, ApiError } = await import('../../test/doubles/api');

const { OperationsOverview } = await import('./OperationsOverview');
const { renderDateInput } = await import('../../lib/date');
const { formatDate } = await import('../../lib/preferences');
const i18n = (await import('../../i18n')).default;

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

/**
 * The page the tests that turn pages are served instead. A row costs about 10 ms to build here,
 * so sixty of them timed the walk to the last one out on a loaded machine; five still takes
 * three pages to walk, and a continuation still has to resume behind the right row.
 */
const SHORT_PAGE = 5;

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
    categoryId: null as string | null,
    categoryName: null as string | null,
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

/** Two accounts, so the account filter has something to pick between. */
const ACCOUNTS = [
  { id: 'a1', name: 'Compte courant', archived: false },
  { id: 'a2', name: 'Livret A', archived: false },
];

/** One operation as the route hands it over. */
type Row = ReturnType<typeof rows>[number];

/**
 * The route, applying the filters itself.
 *
 * That is the point of the double and not an accident of it: the browser is not allowed to
 * sift the rows it holds, so a fake that returned everything and let the page narrow it
 * would pass whatever the page did. Here the narrowing happens where the database does it,
 * the `total` is counted over the matches, and the pages resume behind the id they name.
 * A screen that filtered its own array would fail the assertions below rather than satisfy
 * them.
 */
function install(all: Row[], page = PAGE) {
  const childrenOf = (id: string) => [
    id,
    ...CATEGORIES.filter((c) => c.parentId === id).map((c) => c.id),
  ];
  get.mockImplementation((path: string) => {
    if (path === '/categories') return Promise.resolve(CATEGORIES);
    if (path === '/accounts') return Promise.resolve(ACCOUNTS);
    if (path.startsWith('/transactions')) {
      const params = new URLSearchParams(path.slice(path.indexOf('?') + 1));
      const q = params.get('q')?.toLowerCase();
      const category = params.get('categoryId');
      let matching = all;
      if (q) {
        matching = matching.filter(
          (r) => r.label.toLowerCase().includes(q) || (r.note ?? '').toLowerCase().includes(q),
        );
      }
      if (params.get('accountId')) {
        matching = matching.filter((r) => r.accountId === params.get('accountId'));
      }
      if (params.get('uncategorized')) matching = matching.filter((r) => r.categoryId === null);
      else if (category) {
        const family = childrenOf(category);
        matching = matching.filter((r) => r.categoryId !== null && family.includes(r.categoryId));
      }
      const from = params.get('from');
      const to = params.get('to');
      if (from) matching = matching.filter((r) => r.date >= from);
      if (to) matching = matching.filter((r) => r.date <= to);
      const direction = params.get('direction');
      if (direction) {
        matching = matching.filter((r) =>
          direction === 'in' ? Number(r.amount) > 0 : Number(r.amount) < 0,
        );
      }
      const after = params.get('after');
      const start = after ? matching.findIndex((r) => r.id === after) + 1 : 0;
      return Promise.resolve({ rows: matching.slice(start, start + page), total: matching.length });
    }
    return Promise.resolve([]);
  });
}

/** Twelve operations spread over both accounts, both signs and the whole taxonomy. */
function statement() {
  const all = rows(12);
  all.forEach((r, i) => {
    r.accountId = i % 3 === 0 ? 'a2' : 'a1';
    r.accountName = i % 3 === 0 ? 'Livret A' : 'Compte courant';
    r.amount = i % 4 === 0 ? '150.00' : '-12.00';
    r.date = `2026-07-${String(i + 1).padStart(2, '0')}`;
  });
  all[1]!.categoryId = 'c-water';
  all[1]!.categoryName = 'Eau';
  all[2]!.categoryId = 'c-insurance';
  all[2]!.categoryName = 'Assurance';
  all[3]!.categoryId = 'c-home';
  all[3]!.categoryName = 'Logement';
  all[4]!.categoryId = 'c-food';
  all[4]!.categoryName = 'Alimentation';
  install(all);
  return all;
}

/** `n` plain operations behind that route. */
function answer(total: number, notes: Record<number, string> = {}) {
  install(rows(total, notes));
}

/**
 * The count beside the title. Anchored on the whole string rather than on a word, because
 * `Assurance` is a category of the default tree and a loose `/sur/` matched its option too.
 */
const count = () => screen.getByText(/^\d+ (chargées|sur \d+)$/).textContent;

/**
 * The next-page button, found by its text rather than by its accessible name.
 *
 * The one place in this file where that trade is worth making, and it is a measured one. A
 * `*ByRole` query walks the whole document and works out a role, a visibility and an
 * accessible name for every candidate it meets; over sixty rows, each carrying a combo box
 * and three named buttons, that is 186 buttons a call and it measured 74 ms against 1 ms for
 * the sweep below.
 *
 * Nothing is given up by it, because the button being a reachable button is asserted where it
 * is the subject rather than the transport: `propose la suite en disant combien il en reste`
 * finds it by role, reads its name, and checks that this is the same element. Here it is only
 * the thing to click.
 */
const loadMore = () =>
  [...document.querySelectorAll('button')].find((b) =>
    b.textContent?.startsWith('Charger les suivantes'),
  ) ?? null;

/**
 * The rows on screen, counted without a document-wide role query. See `clickMore`.
 *
 * `tbody`, and that is what makes it the operations: the table carries a header row, so `getAllByRole('row')` answers one more than the number
 * of operations. Six assertions here counted rows that way and each was off by that one.
 */
const rowCount = () => document.querySelectorAll('tbody tr').length;

/** The same figure once a filter is on, where it counts matches instead of operations. */
const results = () => screen.getByText(/^(\d+ résultats?|\d+ sur \d+ résultats)$/).textContent;
/** The note boxes of the rows, apart from the two date boxes of the filter bar. */
const noteBoxes = () => screen.queryAllByRole('textbox', { name: /^Note de / });
const searchBox = () => screen.getByRole('searchbox', { name: 'Rechercher une opération' });

/**
 * Asks for the next page and waits for it to be on screen.
 *
 * The wait is a bounded run of macrotask turns rather than a `waitFor`, and that is the other
 * half of what this file would otherwise cost. `waitFor` polls on a 50 ms interval, so a walk
 * of three pages spends most of its time asleep between turns, and every poll re-runs the
 * document-wide role query the count above already avoids. React Query resolves a fetched
 * page on a `setTimeout(0)` a few microtask hops away, so the table is one or two turns behind
 * the click and never more: turning the loop by hand costs those turns and nothing else.
 *
 * Bounded rather than open, and asserted rather than merely exhausted, so a page that never
 * arrives fails here on a row count a reader can act on instead of timing the test out.
 */
async function clickMore() {
  const before = rowCount();
  await act(async () => {
    loadMore()!.click();
  });
  for (let turn = 0; turn < 20 && rowCount() === before; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  expect(rowCount()).toBeGreaterThan(before);
}

/** The address, as the router holds it. `MemoryRouter` never touches `window.location`. */
function Address() {
  const location = useLocation();
  return <span data-testid="address">{`${location.pathname}${location.search}`}</span>;
}

const address = () => screen.getByTestId('address').textContent;

/**
 * The page at an address, because the address is where the filters live.
 *
 * `MemoryRouter` and not a bare render: the filters are read from the query string and
 * written back to it, so a test that mounted the page outside a router would be testing a
 * component that cannot exist in the app. `at` is what a reload, a bookmark or a pasted
 * link hands over.
 */
async function renderPage(at = '/operations') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <MemoryRouter initialEntries={[at]}>
      <QueryClientProvider client={client}>
        <Routes>
          <Route path="/operations" element={<OperationsOverview />} />
        </Routes>
        <Address />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  await screen.findByRole('table');
  return view;
}

/** The page without waiting for a table, for the addresses that never produce one. */
function renderAt(at: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[at]}>
      <QueryClientProvider client={client}>
        <Routes>
          <Route path="/operations" element={<OperationsOverview />} />
        </Routes>
        <Address />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeAll(async () => {
  installMatchMedia(false);
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * A row's date: the one the reader's preference names, and set apart from its label.
 *
 * Written as `tx.date` arrives from the API, the ledger shows an ISO day where every
 * other screen of the section goes through `formatDate`. And with no gutter on the cell
 * beside it, zero pixels separate the end of the date from the start of the label over
 * two hundred rows, which reads as "2026-09-26Cinéma".
 */
describe("an operation's date", () => {
  const firstRow = () => document.querySelector('tbody tr')!;
  const dateCell = () => firstRow().children[0]!;

  afterEach(() => {
    localStorage.removeItem('badlen:pref:date');
  });

  it('follows the format setting, and writes no ISO by default', async () => {
    answer(3);
    await renderPage();

    // `locale` is the preference's default, and an ISO day is a different form from any
    // the preference names.
    expect(dateCell().textContent).toBe('01 juil. 2026');
  });

  it('writes ISO when ISO is what the reader chose', async () => {
    localStorage.setItem('badlen:pref:date', 'iso');
    answer(3);
    await renderPage();

    expect(dateCell().textContent).toBe('2026-07-01');
  });

  it('writes day/month/year when that is the one', async () => {
    localStorage.setItem('badlen:pref:date', 'dmy');
    answer(3);
    await renderPage();

    expect(dateCell().textContent).toBe('01/07/2026');
  });

  it('separates the date from the label by the gutter the other columns use', async () => {
    answer(3);
    await renderPage();

    // jsdom lays nothing out, so the proof is the class rather than the pixels: `pl-3`,
    // the same gutter the last column of this table already carries and every column of
    // the Transactions tab's.
    expect((firstRow().children[1] as HTMLElement).className).toContain('pl-3');
  });
});

/**
 * A screen reader has no shape to read: without header cells it announced a row as five
 * unrelated values (`tools/a11y.mjs`). The headers are drawn now, since two of them sort.
 */
describe('the table headers', () => {
  it('names the five columns, and the table itself', async () => {
    answer(3);
    await renderPage();

    expect(screen.getByRole('table', { name: 'Opérations' })).toBeTruthy();
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Date',
      'Libellé',
      'Catégorie',
      'Montant',
      'Actions',
    ]);
  });

  it('lays down as many of them as a row carries cells', async () => {
    answer(3);
    await renderPage();

    // What makes a header a header of something: a column short of a name would leave one
    // cell of every row announced alone, which is the defect this row exists to remove.
    const heads = screen.getAllByRole('columnheader').length;
    for (const row of document.querySelectorAll<HTMLTableRowElement>('tbody tr')) {
      expect(row.cells).toHaveLength(heads);
    }
  });
});

/**
 * The count beside the title cannot be `{txs.length}` and nothing else, which is the
 * size of what one request brought back. On an account holding more operations than a
 * request carries, that number is the cap, printed as if it were the total: 200 shown to
 * a reader who owns 5304, with nothing on screen saying the two are different numbers.
 *
 * The list is read a page at a time, deliberately. So the page has to say which of the two
 * numbers it is showing, and the reader has to be able to ask for the rest.
 */
describe('the count of operations', () => {
  it('names what it counts, rather than laying down a bare number', async () => {
    answer(3);
    await renderPage();

    expect(count()).toBe('3 chargées');
  });

  it('tells what is loaded apart from what exists', async () => {
    install(rows(12), SHORT_PAGE);
    await renderPage();

    expect(count()).toBe('5 sur 12');
    expect(rowCount()).toBe(SHORT_PAGE);
  });

  it('offers no continuation when the list is whole', async () => {
    install(rows(SHORT_PAGE - 1), SHORT_PAGE);
    await renderPage();

    expect(loadMore()).toBeNull();
  });
});

describe('the progressive loading', () => {
  it('offers the continuation while saying how many are left', async () => {
    install(rows(12), SHORT_PAGE);
    await renderPage();

    // By role here and by text everywhere else, which is where the whole of this file's
    // accessibility claim on this control rests: this is the test that has the button
    // for a subject, so this is where a control that stopped being reachable, or stopped
    // being named after what it loads, has to be caught. The last line ties the cheap
    // lookup to it, so the two can never drift onto different buttons.
    const button = screen.getByRole('button', { name: /^Charger les suivantes/ });
    expect(button.textContent).toBe('Charger les suivantes (7 restantes)');
    expect(loadMore()).toBe(button);
  });

  it('adds the next page under the ones already read, without replaying them', async () => {
    install(rows(12), SHORT_PAGE);
    await renderPage();

    await clickMore();

    expect(count()).toBe('10 sur 12');
    expect(rowCount()).toBe(10);
    // The second request resumed behind the last row of the first, rather than asking for
    // the first page a second time.
    expect(get).toHaveBeenCalledWith(`/transactions?after=t${SHORT_PAGE - 1}`);
  });

  /**
   * The point of the whole exercise: a reader can reach every operation they own, and once
   * they have, the page says so with one number instead of two and stops offering more.
   */
  it('walks down to the last operation, then goes quiet', async () => {
    install(rows(12), SHORT_PAGE);
    await renderPage();

    while (loadMore()) await clickMore();

    expect(count()).toBe('12 chargées');
    expect(rowCount()).toBe(12);
    expect(get).toHaveBeenCalledTimes(5);
  });
});

/**
 * The annotation a reader writes on one line. It is the only thing on the row a bank never
 * supplies, and the whole point of it is that it costs nothing when there is none: no empty
 * box, no placeholder line, nothing added to the rows that carry no note.
 */
describe('the free-text note', () => {
  const noted = () => screen.getByText('Diner avec Camille');

  it('takes up nothing at all on the rows that carry none', async () => {
    answer(5);
    await renderPage();

    // Scoped to the note, because the filter bar above the table carries two date boxes
    // of its own and a bare `textbox` query sweeps them up.
    expect(noteBoxes()).toEqual([]);
    // One button per row opens a note, and it lives in the group the row already had.
    expect(screen.getAllByRole('button', { name: /^Ajouter une note à/ })).toHaveLength(5);
  });

  it('is read inside the row when it exists', async () => {
    answer(5, { 2: 'Diner avec Camille' });
    await renderPage();

    expect(noted()).toBeTruthy();
    // And the row that carries one offers to correct it rather than to start one.
    expect(screen.getAllByRole('button', { name: /^Ajouter une note à/ })).toHaveLength(4);
    expect(screen.getAllByRole('button', { name: /^Modifier la note de/ })).toHaveLength(1);
  });

  it('is written without leaving the page, and lands back on the right operation', async () => {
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

  it('closes on Escape without writing anything', async () => {
    answer(5);
    await renderPage();

    await act(async () => {
      screen.getAllByRole('button', { name: /^Ajouter une note à/ })[0]!.click();
    });
    const { fireEvent } = await import('@testing-library/react');
    await act(async () => {
      fireEvent.keyDown(screen.getByRole('textbox', { name: /^Note de / }), { key: 'Escape' });
    });

    expect(noteBoxes()).toEqual([]);
    expect(patch).not.toHaveBeenCalled();
  });

  it('saves on Enter, and breaks the line on Shift+Enter', async () => {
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
 * Changing a row's category, the most repeated gesture of the app.
 *
 * The box followed the server's answer, so it snapped back to the old category for as
 * long as the request ran, and a refusal left it there without a word.
 */
describe("changing a row's category", () => {
  async function choose(name: string) {
    const picker = screen.getByRole('combobox', { name: /^Catégorie de / });
    fireEvent.click(picker);
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name }));
    });
    return picker;
  }

  it('shows the new choice at once, marked as saving', async () => {
    answer(1);
    patch.mockReturnValue(new Promise(() => {}));
    await renderPage();

    const picker = await choose('Alimentation');
    expect(picker.textContent).toBe('Alimentation');
    expect(picker.getAttribute('aria-busy')).toBe('true');
  });

  it('offers neither a category nor any other change on an operation of an archived account', async () => {
    answer(1);
    const served = get.getMockImplementation()!;
    get.mockImplementation((path: string) =>
      path === '/accounts'
        ? Promise.resolve([{ ...ACCOUNTS[0]!, archived: true }, ACCOUNTS[1]!])
        : served(path),
    );
    await renderPage();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const picker = screen.getByRole('combobox', { name: /^Catégorie de / });
    expect(picker).toHaveProperty('disabled', true);
    expect(document.querySelectorAll('tbody button:not([role="combobox"])')).toHaveLength(0);
  });

  it('goes back to the saved category on a refusal, and says so', async () => {
    answer(1);
    patch.mockRejectedValue(new ApiError(500, 'Le serveur ne répond pas.'));
    await renderPage();

    const picker = await choose('Alimentation');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Opération 0'));
    expect(screen.getByRole('alert').textContent).toContain('Le serveur ne répond pas.');
    expect(picker.textContent).toBe('Non catégorisé');
    expect(picker.hasAttribute('aria-busy')).toBe(false);
  });
});

/**
 * The search bar over the list.
 *
 * One property matters more than every other assertion here: the term goes to the route
 * and the answer comes back from it. The list is read a page at a time, so a box that
 * sifted the rows already in the browser would answer "no such payment" about an operation
 * the reader owns and has never scrolled to, and a search makes a promise a list does not
 * it says it looked. The fake route above narrows the set itself, which is what lets the
 * first test below mean anything at all.
 */
describe('the search bar', () => {
  /** Types into the box and waits for the request the pause sends. */
  async function search(term: string) {
    const { fireEvent } = await import('@testing-library/react');
    await act(async () => {
      fireEvent.change(searchBox(), { target: { value: term } });
      fireEvent.keyDown(searchBox(), { key: 'Enter' });
    });
    const sent = new URLSearchParams({ q: term }).toString();
    await waitFor(() => expect(get).toHaveBeenCalledWith(`/transactions?${sent}`));
  }

  /**
   * The whole point, stated as a test. `Plombier Duchemin` is the 300th of 400 operations
   * and the page holds five of them, so nothing in the browser knows it exists.
   */
  it('finds an operation the page never loaded', async () => {
    const all = rows(400);
    all[300]!.label = 'Plombier Duchemin';
    install(all, SHORT_PAGE);
    await renderPage();
    expect(screen.queryByText('Plombier Duchemin')).toBeNull();

    await search('Plombier');

    expect(await screen.findByText('Plombier Duchemin')).toBeTruthy();
    expect(rowCount()).toBe(1);
  });

  it('searches the note the reader wrote as well', async () => {
    const all = rows(400, { 312: 'Facture 2026-114, Camille me rembourse' });
    install(all, SHORT_PAGE);
    await renderPage();

    await search('2026-114');

    expect(await screen.findByText(/Facture 2026-114/)).toBeTruthy();
    expect(rowCount()).toBe(1);
  });

  /**
   * The count has to say how many operations match, not how many came back, for the same
   * reason it had to stop saying 200 to a reader holding 5304.
   */
  it('counts the results that exist, and not the ones on screen', async () => {
    install(rows(400), SHORT_PAGE);
    await renderPage();

    await search('Opération 1');

    // 1, then 10 to 19, then 100 to 199: a hundred and eleven, of which the page shows five.
    await waitFor(() => expect(results()).toBe('5 sur 111 résultats'));
    expect(rowCount()).toBe(SHORT_PAGE);
  });

  it('announces the number of matches, which nothing else says to a screen reader', async () => {
    install(rows(400), SHORT_PAGE);
    await renderPage();
    await search('Opération 1');
    await waitFor(() => expect(results()).toBe('5 sur 111 résultats'));
    expect(screen.getByText('5 sur 111 résultats').getAttribute('role')).toBe('status');
  });

  it('goes on loading the next ones inside a search', async () => {
    install(rows(400), SHORT_PAGE);
    await renderPage();
    await search('Opération 1');
    await waitFor(() => expect(results()).toBe('5 sur 111 résultats'));

    await clickMore();

    expect(results()).toBe('10 sur 111 résultats');
    // Behind the last row of the first page of the search, which is the fifth match and
    // not the fifth operation: 1, then 10 to 13.
    expect(get).toHaveBeenCalledWith('/transactions?q=Op%C3%A9ration+1&after=t13');
  });

  it('agrees the count in the singular when one operation is left', async () => {
    const all = rows(400);
    all[300]!.label = 'Plombier Duchemin';
    install(all, SHORT_PAGE);
    await renderPage();

    await search('Duchemin');

    await waitFor(() => expect(results()).toBe('1 résultat'));
  });

  /**
   * The two empty lists are two different sentences. Saying "vous n'avez aucune opération"
   * to somebody who mistyped a word makes them doubt their data rather than their search.
   */
  it('says a search found nothing, without saying the list is empty', async () => {
    install(rows(60), SHORT_PAGE);
    await renderPage();

    await search('notaire');

    expect(await screen.findByText('Aucune opération ne correspond')).toBeTruthy();
    expect(screen.queryByText(/Aucune opération pour le moment/)).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('leaves the bar in place when a search finds nothing, and a way out of it', async () => {
    install(rows(60), SHORT_PAGE);
    await renderPage();
    await search('notaire');
    await screen.findByText('Aucune opération ne correspond');

    await act(async () => {
      screen.getByRole('button', { name: 'Effacer les filtres' }).click();
    });

    expect(await screen.findByRole('table')).toBeTruthy();
    expect(searchBox()).toHaveProperty('value', '');
  });
});

/**
 * The filters beside the search, and the two things they owe the reader: they combine, and
 * what is on is readable at a glance and comes off in one gesture.
 */
describe('the filters', () => {
  /**
   * Opens a themed dropdown and picks the entry named.
   *
   * The entries answer to `option` and not to `button`: the list around them says
   * `role="listbox"`, and a listbox whose children are plain buttons is announced as a
   * listbox holding nothing. Looked for inside that list and not on the page, because
   * every native `<select>` of the two hundred rows below offers an `option` of the same
   * name.
   */
  async function pick(control: string, option: string) {
    await act(async () => {
      screen.getByRole('button', { name: new RegExp(`, ${control}$`) }).click();
    });
    await act(async () => {
      within(screen.getByRole('listbox')).getByRole('option', { name: option }).click();
    });
  }

  /**
   * The delicate one. An operation is filed under a leaf and never under its parent as
   * well, so a `Logement` that matched only its own id would show one line out of three
   * and hide exactly what the reader opened it to see.
   */
  it('brings back the sub-categories of a parent category too', async () => {
    statement();
    await renderPage();

    await pick('Catégorie', 'Logement');

    await waitFor(() => expect(get).toHaveBeenCalledWith('/transactions?categoryId=c-home'));
    await waitFor(() => expect(results()).toBe('3 résultats'));
  });

  it('says so on screen rather than leaving it to be guessed', async () => {
    statement();
    await renderPage();

    await pick('Catégorie', 'Logement');

    expect(await screen.findByText(/inclut aussi les opérations classées/)).toBeTruthy();
    expect(screen.getByText('Catégorie : Logement et ses sous-catégories')).toBeTruthy();
  });

  it('brings back that one alone on a sub-category', async () => {
    statement();
    await renderPage();

    await pick('Catégorie', 'Logement > Eau');

    await waitFor(() => expect(results()).toBe('1 résultat'));
    expect(screen.getByText('Catégorie : Logement > Eau')).toBeTruthy();
  });

  it('finds the operations nothing files', async () => {
    statement();
    await renderPage();

    await act(async () => {
      screen.getByRole('switch', { name: 'Sans catégorie' }).click();
    });

    await waitFor(() => expect(get).toHaveBeenCalledWith('/transactions?uncategorized=true'));
    await waitFor(() => expect(results()).toBe('8 résultats'));
  });

  /** The route refuses the pair, so the screen never builds it. */
  it('never turns the uncategorised switch on at the same time as a category', async () => {
    statement();
    await renderPage();
    await pick('Catégorie', 'Logement');
    await waitFor(() => expect(results()).toBe('3 résultats'));

    await act(async () => {
      screen.getByRole('switch', { name: 'Sans catégorie' }).click();
    });

    await waitFor(() => expect(get).toHaveBeenCalledWith('/transactions?uncategorized=true'));
    expect(screen.queryByText(/^Catégorie : /)).toBeNull();
  });

  it('tells money in apart from money out', async () => {
    statement();
    await renderPage();
    expect(screen.getByRole('button', { name: 'Tout' }).getAttribute('aria-pressed')).toBe('true');

    await act(async () => {
      screen.getByRole('button', { name: 'Entrées' }).click();
    });

    await waitFor(() => expect(get).toHaveBeenCalledWith('/transactions?direction=in'));
    await waitFor(() => expect(results()).toBe('3 résultats'));
  });

  it('combines several filters rather than replacing them', async () => {
    statement();
    await renderPage();

    await pick('Compte', 'Compte courant');
    await act(async () => {
      screen.getByRole('button', { name: 'Sorties' }).click();
    });

    await waitFor(() =>
      expect(get).toHaveBeenCalledWith('/transactions?accountId=a1&direction=out'),
    );
    expect(screen.getByText('Compte : Compte courant')).toBeTruthy();
    expect(screen.getByText('Sens : Sorties')).toBeTruthy();
  });

  it('clears everything in one gesture', async () => {
    statement();
    await renderPage();
    await pick('Compte', 'Livret A');
    await act(async () => {
      screen.getByRole('button', { name: 'Entrées' }).click();
    });
    await waitFor(() => expect(screen.getByText('Compte : Livret A')).toBeTruthy());

    await act(async () => {
      screen.getByRole('button', { name: 'Tout effacer' }).click();
    });

    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/transactions'));
    expect(screen.queryByText('Filtres actifs')).toBeNull();
    expect(count()).toBe('12 chargées');
  });

  it('removes one filter without touching the others', async () => {
    statement();
    await renderPage();
    await pick('Compte', 'Livret A');
    await act(async () => {
      screen.getByRole('button', { name: 'Sorties' }).click();
    });
    await waitFor(() =>
      expect(get).toHaveBeenCalledWith('/transactions?accountId=a2&direction=out'),
    );

    await act(async () => {
      screen
        .getByRole('button', { name: 'Retirer le filtre\u202f: Compte\u202f: Livret A' })
        .click();
    });

    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/transactions?direction=out'));
    expect(screen.getByText('Sens : Sorties')).toBeTruthy();
  });

  it('goes back to both ways by its own word', async () => {
    statement();
    await renderPage('/operations?sens=sorties');

    await act(async () => {
      screen.getByRole('button', { name: 'Tout' }).click();
    });

    expect(address()).toBe('/operations');
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/transactions'));
  });
});

/**
 * The filters in the address bar.
 *
 * Searching, opening an operation, coming back and finding an empty box is the classic
 * defect of these screens, and the cure is not to remember the search somewhere clever: it
 * is to put it in the one place a browser already restores. The address is the store here,
 * not a copy of one, so what a reload reads is by construction what the bar was showing.
 *
 * The names are French, like every other user-visible slug in this app, and they are not
 * the names the API takes: the address is a sentence the account's owner reads, the query
 * string is a wire format.
 */
/**
 * The order is asked of the route, never applied to the rows in hand: the list arrives a
 * page at a time, so sorting the loaded slice would put the biggest of 25 first and not the
 * biggest of all.
 */
describe('the order of the list', () => {
  const header = (name: string) =>
    screen.getByRole('columnheader', { name: new RegExp(`^${name}`) });

  it('sorts by amount on the server, biggest first, then smallest first', async () => {
    statement();
    await renderPage();
    expect(header('Date').getAttribute('aria-sort')).toBe('descending');

    await act(async () => {
      within(header('Montant')).getByRole('button').click();
    });
    await waitFor(() => expect(get).toHaveBeenCalledWith('/transactions?sort=amount'));
    expect(address()).toBe('/operations?tri=montant');
    expect(header('Montant').getAttribute('aria-sort')).toBe('descending');
    expect(header('Date').getAttribute('aria-sort')).toBe('none');

    await act(async () => {
      within(header('Montant')).getByRole('button').click();
    });
    await waitFor(() => expect(get).toHaveBeenCalledWith('/transactions?sort=amount&order=asc'));
    expect(address()).toBe('/operations?tri=montant&ordre=croissant');
    expect(header('Montant').getAttribute('aria-sort')).toBe('ascending');
  });

  it('starts from the order an address names, inside its filters', async () => {
    statement();

    await renderPage('/operations?sens=sorties&tri=montant&ordre=croissant');

    await waitFor(() =>
      expect(get).toHaveBeenCalledWith('/transactions?direction=out&sort=amount&order=asc'),
    );
    expect(header('Montant').getAttribute('aria-sort')).toBe('ascending');
  });

  it('keeps the order when the filters are cleared', async () => {
    statement();
    await renderPage('/operations?sens=sorties&tri=montant');

    await act(async () => {
      screen.getByRole('button', { name: 'Tout effacer' }).click();
    });

    expect(address()).toBe('/operations?tri=montant');
  });
});

describe('the state of the search in the address', () => {
  it('writes the search and the filters into the address in French', async () => {
    statement();
    await renderPage();
    const { fireEvent } = await import('@testing-library/react');

    await act(async () => {
      fireEvent.change(searchBox(), { target: { value: 'plombier' } });
      fireEvent.keyDown(searchBox(), { key: 'Enter' });
    });
    await act(async () => {
      screen.getByRole('button', { name: 'Sorties' }).click();
    });

    expect(address()).toBe('/operations?recherche=plombier&sens=sorties');
  });

  it('takes the filter the reader removes out of the address', async () => {
    statement();
    await renderPage('/operations?compte=a1&sens=sorties');

    await act(async () => {
      screen
        .getByRole('button', { name: 'Retirer le filtre\u202f: Compte\u202f: Compte courant' })
        .click();
    });

    expect(address()).toBe('/operations?sens=sorties');

    await act(async () => {
      screen.getByRole('button', { name: 'Tout effacer' }).click();
    });

    expect(address()).toBe('/operations');
  });

  /**
   * A reload, a bookmark, a pasted link: all three arrive here, as an address and nothing
   * else. What the page asks the route for has to come from it alone.
   */
  it('starts from an address and asks for exactly what it describes', async () => {
    statement();

    await renderPage('/operations?recherche=Op%C3%A9ration&compte=a1&sens=sorties');

    await waitFor(() =>
      expect(get).toHaveBeenCalledWith('/transactions?q=Op%C3%A9ration&accountId=a1&direction=out'),
    );
  });

  it('redraws the bar from the address, active filters included', async () => {
    statement();

    renderAt('/operations?recherche=plombier&compte=a2&categorie=c-home&du=2026-07-01');

    // Awaited one by one: the account and category names are fetched, so the chips name
    // the ids until those answers land.
    expect(await screen.findByText('Recherche : plombier')).toBeTruthy();
    expect(await screen.findByText('Compte : Livret A')).toBeTruthy();
    expect(await screen.findByText('Catégorie : Logement et ses sous-catégories')).toBeTruthy();
    expect(screen.getByText('Depuis le 2026-07-01')).toBeTruthy();
    expect(searchBox()).toHaveProperty('value', 'plombier');
  });

  it('reads the switch out of the address', async () => {
    statement();

    await renderPage('/operations?sans-categorie=1');

    await waitFor(() => expect(get).toHaveBeenCalledWith('/transactions?uncategorized=true'));
    expect(screen.getByRole('switch', { name: 'Sans catégorie' })).toHaveProperty(
      'ariaChecked',
      'true',
    );
  });

  /**
   * An address is typed, truncated and pasted. Anything this app did not write is read as
   * absent rather than sent on, so the page never asks the route a question it refuses.
   */
  it('ignores what a hand-edited address claims, rather than passing it on', async () => {
    statement();

    await renderPage('/operations?sens=n%27importe+quoi&du=hier&au=2026-13-45');

    await waitFor(() => expect(get).toHaveBeenCalledWith('/transactions'));
    expect(screen.queryByText('Filtres actifs')).toBeNull();
  });

  it('never sends a category and the uncategorised flag together', async () => {
    statement();

    await renderPage('/operations?categorie=c-home&sans-categorie=1');

    await waitFor(() => expect(get).toHaveBeenCalledWith('/transactions?uncategorized=true'));
  });

  /**
   * A window with no day in it is a question with no answer, not a question with no result.
   * The page says so and asks nothing, rather than leaving the previous answer standing
   * under the impossible dates.
   */
  it('refuses a period whose end precedes its start, without asking anything', async () => {
    statement();
    renderAt('/operations?du=2026-08-01&au=2026-07-01');

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(get).not.toHaveBeenCalledWith(expect.stringContaining('from=2026-08-01'));
    expect(screen.queryByRole('table')).toBeNull();

    await act(async () => {
      screen.getByRole('button', { name: 'Effacer la période' }).click();
    });

    expect(await screen.findByRole('table')).toBeTruthy();
  });
});

/**
 * A request that failed and an account with nothing in it are two different sentences,
 * and the second must never be printed for the first.
 *
 * With the API down, saying "Aucune opération pour l'instant. Importez un relevé pour
 * commencer." over a database holding four hundred of them is worse than a blank screen:
 * a blank screen puzzles a reader, and this one tells them their money is gone.
 */
describe('when the list does not arrive', () => {
  const refuse = () =>
    get.mockImplementation((path: string) => {
      if (path.startsWith('/transactions')) return Promise.reject(new ApiError(502, '502'));
      if (path === '/categories') return Promise.resolve(CATEGORIES);
      if (path === '/accounts') return Promise.resolve(ACCOUNTS);
      return Promise.resolve([]);
    });

  it('never says the account is empty', async () => {
    refuse();
    renderAt('/operations');

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/Aucune opération pour l'instant/)).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('says what is happening, and offers to ask again', async () => {
    refuse();
    renderAt('/operations');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("Ces données n'ont pas pu être chargées");
    // The failure itself never reaches the reader; the way out does.
    expect(alert.textContent).not.toContain('502');

    const calls = get.mock.calls.filter((c) => String(c[0]).startsWith('/transactions')).length;
    await act(async () => {
      screen.getByRole('button', { name: 'Réessayer' }).click();
    });
    await waitFor(() =>
      expect(
        get.mock.calls.filter((c) => String(c[0]).startsWith('/transactions')).length,
      ).toBeGreaterThan(calls),
    );
  });

  it('keeps the operations already on screen when a request fails', async () => {
    answer(12);
    await renderPage('/operations');
    expect(rowCount()).toBe(12);

    // The next question fails. What is on screen answered the previous one and is
    // still true: a momentary failure must not empty a page that had data.
    get.mockImplementation((path: string) =>
      path.startsWith('/transactions')
        ? Promise.reject(new ApiError(502, '502'))
        : Promise.resolve([]),
    );
    await act(async () => {
      fireEvent.change(searchBox(), { target: { value: 'carburant' } });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(rowCount()).toBe(12);
    expect(screen.queryByText(/Aucune opération pour l'instant/)).toBeNull();
  });
});

/**
 * The wait, which must not wear the first-run page's clothes.
 *
 * A guard written for the failure alone stops there: with the request merely in flight,
 * the chain of branches falls through to the empty state, and "Aucune operation pour
 * l'instant" stands over the demonstration account's four hundred operations for 320 ms
 * on a local network and 720 ms under Slow 3G. The sentence is the same one, and so is
 * the harm; only the cause differs.
 *
 * These four hold the whole distinction: nothing claimed before the answer, something said
 * to a reader who cannot see the screen, no verdict on a search either, and the account
 * that really is empty still told so at once.
 */
describe('while the list is arriving', () => {
  /** A route that never answers, so what is on screen is the wait and nothing else. */
  const hold = () =>
    get.mockImplementation((path: string) => {
      if (path.startsWith('/transactions')) return new Promise(() => {});
      if (path === '/categories') return Promise.resolve(CATEGORIES);
      if (path === '/accounts') return Promise.resolve(ACCOUNTS);
      return Promise.resolve([]);
    });

  /** One macrotask turn, which is what react-query needs to settle the two that answered. */
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

  it('does not say the account is empty before it has the answer', async () => {
    hold();
    renderAt('/operations');
    await settle();

    expect(screen.queryByText(/Aucune opération pour l'instant/)).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('says it is loading to whoever cannot see the screen', async () => {
    hold();
    renderAt('/operations');
    await settle();

    expect(screen.getByRole('status').textContent).toBe('Chargement de vos opérations…');
  });

  it('does not judge the search either before it has been asked', async () => {
    hold();
    renderAt('/operations?recherche=carburant');
    await settle();

    expect(screen.queryByText('Aucune opération ne correspond')).toBeNull();
  });

  it('leaves its empty state to the account that really is empty', async () => {
    answer(0);
    renderAt('/operations');

    expect(await screen.findByText(/Aucune opération pour l'instant/)).toBeTruthy();
  });
});

/**
 * The first-run page, which is the one state where the reader has nothing to act on
 * but the button.
 *
 * That button is offered once, not twice: once in the header, where it lives in every
 * other state, and not again inside the empty card, 213px below and identical to it.
 * Two primary buttons doing the same thing, with nothing between them but the sentence
 * explaining the page, is a reader asking which of the two is the real one.
 */
describe('the page on a first visit', () => {
  it('offers one way in and no second button', async () => {
    answer(0);
    renderAt('/operations');

    expect(await screen.findByText(/Aucune opération pour l'instant/)).toBeTruthy();
    // Settled, not mid-flight: the search bar comes off once the list has answered and
    // the header button only exists once the accounts have, so counting before both
    // would count a page still assembling itself.
    await waitFor(() => expect(screen.queryByRole('searchbox')).toBeNull());
    expect(screen.getAllByRole('button', { name: 'Nouvelle opération' })).toHaveLength(1);
  });
});

/**
 * What an edit made here expires elsewhere.
 *
 * The insight cards are the same transactions summed a third way, and they are read with
 * a 30-second `staleTime`: filing an operation under a category left the card that counts
 * uncategorized operations showing the figure the edit had just made wrong, for half a
 * minute, on the screen the reader was looking at. So the assertion is not that a key was
 * passed to `invalidateQueries` but that a mounted reader of the insights really read
 * again.
 */
describe('editing an operation', () => {
  /** A reader of the insights, mounted beside the list, counting its own fetches. */
  function InsightsProbe({ onFetch }: { onFetch: () => number }) {
    const { data } = useQuery({
      queryKey: ['insights', 'fr'],
      queryFn: () => Promise.resolve(onFetch()),
      staleTime: 30_000,
    });
    return <span data-testid="insights">{data ?? ''}</span>;
  }

  it('makes the insight cards read again', async () => {
    answer(1);
    let reads = 0;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    patch.mockResolvedValue({});
    render(
      <MemoryRouter initialEntries={['/operations']}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route path="/operations" element={<OperationsOverview />} />
          </Routes>
          <InsightsProbe onFetch={() => ++reads} />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    await screen.findByRole('table');
    await waitFor(() => expect(screen.getByTestId('insights').textContent).toBe('1'));

    fireEvent.click(screen.getByRole('combobox', { name: /^Catégorie de / }));
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: 'Alimentation' }));
    });
    await waitFor(() => expect(patch).toHaveBeenCalled());

    // Stale by itself would leave the figure on screen until something else woke it.
    await waitFor(() => expect(screen.getByTestId('insights').textContent).toBe('2'));
  });
});

/**
 * Deleting one operation, from the ledger.
 *
 * The gesture is shared with the Mouvements tab (`useOperationDeletion`), and the two
 * screens are held to it separately: what the reader gets out of it is the row gone here
 * and the row gone there, and a hook proved on one caller is a hook proved nowhere.
 */
describe('deleting an operation', () => {
  const dialog = () => document.querySelector('dialog[open]');
  const confirm = () =>
    [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Supprimer')!;

  async function ask(label: string) {
    await act(async () => {
      fireEvent.click(screen.getByLabelText(`Supprimer ${label}`));
    });
  }

  it('takes the row off the list and refetches what the deletion changed', async () => {
    const all = rows(3);
    install(all);
    await renderPage();
    expect(rowCount()).toBe(3);

    await ask('Opération 1');
    // Nothing is sent while the question is on screen.
    expect(del).not.toHaveBeenCalled();

    del.mockImplementation(async (path: string) => {
      install(all.filter((r) => path !== `/transactions/${r.id}`));
      return undefined;
    });
    const before = get.mock.calls.length;
    await act(async () => {
      confirm().click();
    });

    expect(del).toHaveBeenCalledWith('/transactions/t1');
    await waitFor(() => expect(rowCount()).toBe(2));
    expect(screen.queryByText('Opération 1')).toBeNull();
    // The question closes on its own, rather than sitting over the list it just changed.
    expect(dialog()).toBeNull();
    // The list is read again rather than patched in the browser: the count beside the
    // title comes from the same answer as the rows, and a spliced array would lie.
    expect(get.mock.calls.length).toBeGreaterThan(before);
  });

  it('keeps the question open and says on it what the route refused', async () => {
    answer(3);
    await renderPage();

    await ask('Opération 1');
    del.mockRejectedValue(new ApiError(409, 'Cette opération est verrouillée.'));
    await act(async () => {
      confirm().click();
    });

    // On the dialog, where the reader is looking, and not on the page behind it.
    await waitFor(() =>
      expect(dialog()!.querySelector('[role=alert]')?.textContent).toBe(
        'Cette opération est verrouillée.',
      ),
    );
    expect(rowCount()).toBe(3);
  });
});

/**
 * What the next entry opens on.
 *
 * The form closes on every save and used to open again on today and the first account,
 * so seven Saturday receipts were seven times the same two gestures. The entry before it
 * is what it opens on now, and these say where that stops: not the category, not an edit,
 * and not a second visit.
 */
describe('what the next entry opens on', () => {
  const dialog = () => document.querySelector('dialog[open]') as HTMLElement;
  /** Inside the dialog, because the page behind it carries the same names. */
  const field = (label: string) => within(dialog()).getByLabelText(label) as HTMLInputElement;
  /** A `Select` shows its value on its trigger and its options once that is clicked. */
  const chosen = (label: string) =>
    within(dialog()).getByRole('button', { name: new RegExp(`, ${label}$`) }).textContent;

  async function choose(label: string, option: string) {
    await act(async () => {
      within(dialog())
        .getByRole('button', { name: new RegExp(`, ${label}$`) })
        .click();
    });
    await act(async () => {
      within(dialog()).getByRole('option', { name: option }).click();
    });
  }

  async function openNew() {
    await act(async () => {
      screen.getByRole('button', { name: 'Nouvelle opération' }).click();
    });
  }

  /** One operation entered the way a reader does, and saved. */
  async function enter({
    account = 'Compte courant',
    day,
    category,
  }: {
    account?: string;
    day?: string;
    category?: string;
  }) {
    await openNew();
    if (day !== undefined) {
      await act(async () => {
        fireEvent.change(field('Date'), { target: { value: day } });
      });
    }
    await choose('Compte', account);
    await act(async () => {
      fireEvent.change(field('Montant'), { target: { value: '-12,50' } });
      fireEvent.change(field('Libellé'), { target: { value: 'Boulangerie' } });
    });
    if (category !== undefined) await choose('Catégorie', category);
    await act(async () => {
      within(dialog()).getByRole('button', { name: 'Enregistrer' }).click();
    });
    expect(post).toHaveBeenCalled();
    expect(dialog()).toBeNull();
  }

  it('opens on today and on no account before anything is entered', async () => {
    answer(3);
    await renderPage();
    await openNew();
    expect(field('Date').value).toBe(renderDateInput(formatDate(new Date(), 'iso')));
    expect(chosen('Compte')).toBe('Choisir…');
  });

  // It used to land on the first of the reader's accounts, which nobody had picked.
  it('refuses an entry whose account was never picked, under the picker', async () => {
    answer(3);
    await renderPage();
    await openNew();
    await act(async () => {
      fireEvent.change(field('Montant'), { target: { value: '-12,50' } });
      fireEvent.change(field('Libellé'), { target: { value: 'Boulangerie' } });
    });
    await act(async () => {
      within(dialog()).getByRole('button', { name: 'Enregistrer' }).click();
    });

    expect(post).not.toHaveBeenCalled();
    const picker = within(dialog()).getByRole('button', { name: /, Compte$/ });
    expect(picker.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(picker.getAttribute('aria-describedby')!)!.textContent).toBe(
      'Compte : faites un choix dans la liste.',
    );
    expect(document.activeElement).toBe(picker);
  });

  it('opens on the account and the day of the entry before it', async () => {
    answer(3);
    post.mockResolvedValue({});
    await renderPage();
    await enter({ account: 'Livret A', day: '15/07/2026' });

    await openNew();
    expect(chosen('Compte')).toBe('Livret A');
    expect(field('Date').value).toBe('15 juil. 2026');
  });

  it('never carries the category, which a wrong one would file ten rows under', async () => {
    answer(3);
    post.mockResolvedValue({});
    await renderPage();
    await enter({ day: '15/07/2026', category: 'Alimentation' });

    await openNew();
    expect(chosen('Catégorie')).toBe('Non catégorisé');
  });

  it('is not fed by an edit, which states a row and does not start a run', async () => {
    answer(3);
    post.mockResolvedValue({});
    patch.mockResolvedValue({});
    await renderPage();
    await enter({ day: '15/07/2026' });

    await act(async () => {
      screen.getByRole('button', { name: 'Modifier Opération 0' }).click();
    });
    await act(async () => {
      fireEvent.change(field('Libellé'), { target: { value: 'Opération zéro' } });
    });
    await act(async () => {
      within(dialog()).getByRole('button', { name: 'Enregistrer' }).click();
    });
    expect(patch).toHaveBeenCalled();

    await openNew();
    expect(field('Date').value).toBe('15 juil. 2026');
  });

  it('forgets it on the next visit, so one entry a month opens on today', async () => {
    answer(3);
    post.mockResolvedValue({});
    await renderPage();
    await enter({ account: 'Livret A', day: '15/07/2026' });

    cleanup();
    await renderPage();
    await openNew();
    expect(field('Date').value).toBe(renderDateInput(formatDate(new Date(), 'iso')));
    expect(chosen('Compte')).toBe('Choisir…');
  });

  // The reader's own day, on either side of Greenwich, in the hour where UTC already says another.
  it.each([
    ['Europe/Paris', '2026-11-22T23:30:00Z'],
    ['America/New_York', '2026-11-24T04:30:00Z'],
  ])('opens on the local day in %s at %s', async (zone, instant) => {
    const saved = process.env.TZ;
    process.env.TZ = zone;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(instant));
    try {
      answer(3);
      await renderPage();
      await openNew();
      expect(field('Date').value).toBe(renderDateInput('2026-11-23'));
    } finally {
      vi.useRealTimers();
      if (saved === undefined) delete process.env.TZ;
      else process.env.TZ = saved;
    }
  });
});
