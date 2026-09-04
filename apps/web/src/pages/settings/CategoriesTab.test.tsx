import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import { reachable } from '../../test/inert';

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

// Which account is reading. Mutable, because the demonstration suite below asks the
// same components to answer the other way.
let isDemo = false;
vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { username: 'ada', isDemo } }),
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

/**
 * Two ticks, and the second one is the point. react-query batches its notifications
 * through `setTimeout(cb, 0)`, but only reaches that call after several microtask hops
 * of its own, so a single tick races them and the tab stays on its loading line often
 * enough to redden the gate at random. Crossing one macrotask boundary drains every
 * pending microtask, which is what puts react-query's timer on the queue; the second
 * tick runs it. Not a poll: nothing here waits for an assertion to come true.
 */
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  });

async function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <CategoriesTab />
    </QueryClientProvider>,
  );
  await settle();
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

  /**
   * The counter beside the field is plural, so it is looked up with `count`, and a
   * lookup missing it falls back to a base key that does not exist: i18next then
   * prints `categories.search.matches` on screen and nothing fails. That shipped once
   * already, which is why the assertion is on the sentence and not on the call.
   */
  it('compte ce qui reste, en toutes lettres', async () => {
    answerQueries();
    await renderTab();

    expect(screen.getByText('6 catégories')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/rechercher/i), { target: { value: 'energie' } });
    expect(screen.getByText('2 catégories sur 6')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/rechercher/i), { target: { value: 'Eau' } });
    expect(screen.getByText('2 catégories sur 6')).toBeTruthy();
  });

  it('dit quand aucun nom ne correspond', async () => {
    answerQueries();
    await renderTab();

    fireEvent.change(screen.getByLabelText(/rechercher/i), { target: { value: 'zzz' } });

    expect(screen.getByText(/aucune catégorie ne porte ce nom/i)).toBeTruthy();
  });
});

/**
 * The control that adds a sub-category sits beside its parent's name, and not at the
 * right edge of a full-width row some 500 px away from it. That is what this asserts:
 * one button per parent, named after that parent.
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

/**
 * "Si un malveillant est là il peut tout casser pour les autres": these two cards are
 * where a demonstration visitor could rename a hundred and six categories, delete the
 * rules that place every operation, or re-run the categorisation over the whole
 * account. All of it is one shared account, so any one of those gestures rewrites what
 * the next visitor arrives to read.
 *
 * The search box goes under the veil with the list rather than staying live above it:
 * every name in that card is a rename target, so there is no line of it a demonstration
 * visitor could act on, and a search that filtered a blur would be the one control on
 * the card that answered.
 */
describe('les catégories sur le compte de démonstration', () => {
  it('laisse tout lire et ne laisse rien atteindre', async () => {
    isDemo = true;
    const { container } = await renderTab();

    // Both cards still name themselves and still draw what they are for.
    expect(screen.getByText(i18n.t('settings:categories.rules.title'))).toBeTruthy();
    expect(screen.getAllByText('Logement').length).toBeGreaterThan(0);
    // One marker per card, and no Tab stop anywhere on the tab.
    expect(screen.getAllByText(i18n.t('demoLock.note'))).toHaveLength(2);
    expect(reachable(container)).toEqual([]);
  });

  it('ne change rien pour un compte ordinaire', async () => {
    isDemo = false;
    const { container } = await renderTab();

    expect(container.querySelector('[inert]')).toBeNull();
    expect(screen.queryByText(i18n.t('demoLock.note'))).toBeNull();
    expect(reachable(container).length).toBeGreaterThan(0);
  });
});
