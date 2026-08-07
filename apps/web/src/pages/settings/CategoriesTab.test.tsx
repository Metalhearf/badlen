import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';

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

vi.mock('../../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: vi.fn(),
    patch: (path: string, body?: unknown) => patch(path, body),
    del: vi.fn(),
  },
  ApiError: FakeApiError,
}));

const { CategoriesTab } = await import('./CategoriesTab');
const i18n = (await import('../../i18n')).default;

/**
 * Two parents and their children, which is the shape that matters here: the tab
 * inherited a tree of 19 parents and 87 children shown expanded in one column, and
 * what replaced it is a fold and a search. Three children under one parent is enough
 * for both to have something to hide.
 */
const CATEGORIES = [
  { id: 'home', name: 'Logement', parentId: null },
  { id: 'leisure', name: 'Loisirs', parentId: null },
  { id: 'energy', name: 'Énergie', parentId: 'home' },
  { id: 'water', name: 'Eau', parentId: 'home' },
  { id: 'rent', name: 'Loyer et charges', parentId: 'home' },
  { id: 'books', name: 'Livres et disques', parentId: 'leisure' },
];

function answerQueries(categories = CATEGORIES) {
  get.mockImplementation((path: string) => {
    if (path === '/categories/rules') return Promise.resolve([]);
    if (path === '/categories') return Promise.resolve(categories);
    return Promise.resolve([]);
  });
}

async function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <CategoriesTab />
    </QueryClientProvider>,
  );
  // react-query notifies through setTimeout(cb, 0), so the render carrying the
  // answered queries is one macrotask behind the promise; `act` alone leaves the
  // card on its loading line.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return view;
}

async function click(name: RegExp) {
  const button = await screen.findByRole('button', { name });
  await act(async () => {
    button.click();
  });
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * These cards answer with one banner, for their six mutations alike, and that banner
 * was a bare `div` on the page they come from: the refusal that says a category
 * already bears that name reached the eye and nothing else. A refusal now speaks as
 * `alert`, a success as `status`.
 */
describe('la banniere de l’onglet Categories', () => {
  async function rename(to: string) {
    answerQueries();
    await renderTab();
    await click(/^renommer « Loisirs »$/i);
    fireEvent.change(screen.getByLabelText(/nouveau nom/i), { target: { value: to } });
    await click(/^renommer$/i);
  }

  it('crie le refus du serveur, plutot que de le montrer en silence', async () => {
    patch.mockRejectedValue(
      new FakeApiError(409, 'Une catégorie porte déjà ce nom au même niveau'),
    );
    await rename('logement');

    const banner = await screen.findByRole('alert');
    expect(banner.textContent).toContain('porte déjà ce nom');
  });

  it('annonce poliment ce qui a reussi', async () => {
    patch.mockResolvedValue({ id: 'leisure', name: 'Sorties', parentId: null });
    await rename('Sorties');

    const banner = await screen.findByRole('status');
    expect(banner.textContent).toContain('renommée');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

/**
 * The reason the tree moved rather than only moved house: 87 sub-categories listed
 * open in one column made a page four screens tall, and finding one meant reading
 * all of them. What answers that is a fold and a search, so both are asserted here.
 */
describe('trouver une categorie parmi les autres', () => {
  it('replie les sous-categories, et n’en montre aucune tant qu’on ne l’a pas demande', async () => {
    answerQueries();
    await renderTab();

    // The parents are the whole list on arrival, each announcing how many children
    // it is holding back.
    expect(screen.getByRole('button', { name: /^Logement, 3 sous-catégories$/ })).toBeTruthy();
    expect(screen.queryByText('Énergie')).toBeNull();
    expect(screen.queryByText('Eau')).toBeNull();

    await click(/^Logement, 3 sous-catégories$/);

    expect(screen.getByText('Énergie')).toBeTruthy();
    // Unfolding one parent says nothing about the other.
    expect(screen.queryByText('Livres et disques')).toBeNull();
  });

  it('trouve une sous-categorie sans ses accents, et laisse le reste replie', async () => {
    answerQueries();
    await renderTab();

    fireEvent.change(screen.getByLabelText(/rechercher/i), { target: { value: 'energie' } });

    // The match is shown open, under the parent that owns it, and nothing else of
    // that parent's three children comes with it.
    expect(screen.getByText('Énergie')).toBeTruthy();
    expect(screen.queryByText('Eau')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Loisirs, 1 sous-catégorie$/ })).toBeNull();
  });

  it('dit quand aucun nom ne correspond', async () => {
    answerQueries();
    await renderTab();

    fireEvent.change(screen.getByLabelText(/rechercher/i), { target: { value: 'zzz' } });

    expect(screen.getByText(/aucune catégorie ne porte ce nom/i)).toBeTruthy();
  });
});

/**
 * The control that adds a sub-category used to sit at the right edge of a full-width
 * row, roughly 500 px from the parent it belonged to. It is now beside its parent's
 * name, which is what this asserts: one button per parent, named after that parent.
 */
describe('ajouter une sous-categorie', () => {
  it('ouvre le champ sous le parent nomme par le bouton', async () => {
    answerQueries();
    await renderTab();

    await click(/^ajouter une sous-catégorie à « Loisirs »$/i);

    const field = screen.getByLabelText(/nom de la sous-catégorie/i) as HTMLInputElement;
    expect(field).toBeTruthy();
    // The form belongs to that parent's own list item, not to the card at large.
    const item = field.closest('li');
    expect(item?.textContent).toContain('Loisirs');
    expect(item?.textContent).not.toContain('Logement');
  });
});
