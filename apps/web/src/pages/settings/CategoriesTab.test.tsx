import { beforeEach, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import { reachable } from '../../test/inert';

installLocalStorage();

const { get, patch, post, del, ApiError } = await import('../../test/doubles/api');

// Which account is reading. Mutable, because the demonstration suite below asks the
// same components to answer the other way.
let isDemo = false;
const { stubSession } = await import('../../test/doubles/auth');
stubSession(() => ({ user: { username: 'ada', isDemo } }));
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

beforeEach(() => {
  answerQueries();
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
describe('the banner of the Categories tab', () => {
  async function rename(to: string) {
    await renderTab();
    await click(/^renommer\s«\sLoisirs\s»$/i);
    fireEvent.change(screen.getByLabelText(/nouveau nom/i), { target: { value: to } });
    await click(/^renommer$/i);
  }

  it("cries out the server's refusal, rather than showing it in silence", async () => {
    patch.mockRejectedValue(new ApiError(409, 'Une catégorie porte déjà ce nom au même niveau'));
    await rename('logement');

    const banner = await screen.findByRole('alert');
    expect(banner.textContent).toContain('porte déjà ce nom');
  });

  it('announces politely what succeeded', async () => {
    patch.mockResolvedValue({ id: 'leisure', name: 'Sorties', parentId: null });
    await rename('Sorties');

    const banner = await screen.findByRole('status');
    expect(banner.textContent).toContain('renommée');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

async function pickCategory(label: string) {
  await click(/, catégorie de la règle$/i);
  await act(async () => {
    screen.getByRole('option', { name: label }).click();
  });
}

describe('adding a rule', () => {
  async function addRule() {
    await renderTab();
    const form = document.querySelector('[name="pattern"]')!.closest('form')!;
    await pickCategory('Logement > Eau');
    fireEvent.change(form.querySelector('[name="pattern"]')!, { target: { value: 'EDF' } });
    fireEvent.change(form.querySelector('[name="priority"]')!, { target: { value: '3' } });
    await act(async () => {
      fireEvent.submit(form);
    });
    await settle();
    return form;
  }
  const value = (form: HTMLFormElement, name: string) =>
    (form.querySelector(`[name="${name}"]`) as HTMLInputElement).value;

  it('keeps the keyword and the priority when the rule is refused', async () => {
    post.mockRejectedValue(new ApiError(400, 'Le mot-clé est trop long.'));
    const form = await addRule();

    expect((await screen.findByRole('alert')).textContent).toContain('trop long');
    expect(value(form, 'pattern')).toBe('EDF');
    expect(value(form, 'priority')).toBe('3');
  });

  it('empties the form once the rule is accepted', async () => {
    post.mockResolvedValue({ id: 'r1', pattern: 'EDF', categoryId: 'water', priority: 3 });
    const form = await addRule();

    expect(post).toHaveBeenCalledWith('/categories/rules', {
      pattern: 'EDF',
      categoryId: 'water',
      priority: 3,
    });
    expect(value(form, 'pattern')).toBe('');
    expect(value(form, 'priority')).toBe('');
  });

  /**
   * A new rule offers to move the operations already filed elsewhere, through the same
   * review the ledger's pass has.
   */
  describe('and what it would refile', () => {
    const MATCH = {
      id: 'tx-1',
      label: 'PRLV EDF CLIENT 0042',
      amount: '-64.20',
      date: '2026-11-03T00:00:00.000Z',
      accountName: 'Compte courant',
      categoryId: 'water',
      categoryName: 'Eau',
      fromCategoryName: 'Loisirs',
      matchedBy: 'rule',
      match: 'EDF',
      stamp: 'stamp-1',
    };

    function previewIs(rows: unknown[]) {
      get.mockImplementation((path: string) => {
        if (path === '/categories/rules') return Promise.resolve([]);
        if (path === '/categories') return Promise.resolve(CATEGORIES);
        if (path.startsWith('/transactions/auto-categorize/preview')) return Promise.resolve(rows);
        return Promise.resolve([]);
      });
    }

    it('asks which rule it is for, and lists where each match is filed today', async () => {
      previewIs([MATCH]);
      post.mockResolvedValue({ id: 'r9', pattern: 'EDF', categoryId: 'water', priority: 3 });
      await addRule();

      expect(get).toHaveBeenCalledWith('/transactions/auto-categorize/preview?refileRule=r9');
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('PRLV EDF CLIENT 0042')).toBeTruthy();
      expect(dialog.textContent).toContain('actuellement dans « Loisirs »');
      expect(within(dialog).getByRole('button', { name: 'Reclasser 1 opération' })).toBeTruthy();
    });

    it('files nothing until the reader confirms, then asks the server to refile', async () => {
      previewIs([MATCH]);
      post.mockResolvedValue({ id: 'r9', pattern: 'EDF', categoryId: 'water', priority: 3 });
      await addRule();
      const dialog = await screen.findByRole('dialog');
      expect(post).not.toHaveBeenCalledWith(
        '/transactions/auto-categorize/apply',
        expect.anything(),
      );

      await act(async () => {
        within(dialog).getByRole('button', { name: 'Reclasser 1 opération' }).click();
      });
      await settle();

      expect(post).toHaveBeenCalledWith('/transactions/auto-categorize/apply', {
        refile: true,
        choices: [{ id: 'tx-1', stamp: 'stamp-1', categoryId: 'water' }],
      });
    });

    it('says how many it left out because they changed since the preview', async () => {
      previewIs([MATCH]);
      post.mockImplementation(async (path: string) =>
        path === '/categories/rules'
          ? { id: 'r9', pattern: 'EDF', categoryId: 'water', priority: 3 }
          : { categorized: 1, stale: 2 },
      );
      await addRule();
      const dialog = await screen.findByRole('dialog');

      await act(async () => {
        within(dialog).getByRole('button', { name: 'Reclasser 1 opération' }).click();
      });
      await settle();

      const notice = (await screen.findByRole('status')).textContent;
      expect(notice).toContain('1 opération reclassée');
      expect(notice).toContain('2 laissées de côté, modifiées entre-temps');
    });

    it('keeps the rule-added notice beside the result of the run it triggers', async () => {
      previewIs([MATCH]);
      post.mockImplementation(async (path: string) =>
        path === '/categories/rules'
          ? { id: 'r9', pattern: 'EDF', categoryId: 'water', priority: 3 }
          : { scanned: 3, categorized: 1, byCategory: {} },
      );
      await addRule();

      const notice = (await screen.findByRole('status')).textContent;
      expect(notice).toContain('Règle ajoutée');
      expect(notice).toContain('1 opération recatégorisée');
    });

    it('opens nothing when no filed operation matches', async () => {
      previewIs([]);
      post.mockResolvedValue({ id: 'r9', pattern: 'EDF', categoryId: 'water', priority: 3 });
      await addRule();

      expect(get).toHaveBeenCalledWith('/transactions/auto-categorize/preview?refileRule=r9');
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  // It used to be filed under the first category of the list, which nobody had picked.
  it('refuses a rule whose category was never picked, under the picker', async () => {
    await renderTab();
    fireEvent.change(screen.getByLabelText('Mot-clé'), { target: { value: 'CARREFOUR' } });
    const form = document.querySelector('[name="pattern"]')!.closest('form')!;
    await act(async () => form.requestSubmit());

    expect(post).not.toHaveBeenCalledWith('/categories/rules', expect.anything());
    const picker = screen.getByRole('button', { name: /, catégorie de la règle$/i });
    expect(picker.textContent).toContain('Choisir');
    expect(picker.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(picker.getAttribute('aria-describedby')!)!.textContent).toBe(
      'Catégorie : faites un choix dans la liste.',
    );
    expect(document.activeElement).toBe(picker);
  });
});

/**
 * The reason the tree moved rather than only moved house: 87 sub-categories listed
 * open in one column made a page four screens tall, and finding one meant reading
 * all of them. What answers that is a fold and a search, so both are asserted here.
 */
describe('finding one category among the others', () => {
  it('folds the sub-categories, and shows none until it is asked to', async () => {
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

  it('finds a sub-category without its accents, and leaves the rest folded', async () => {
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
  it('counts what is left, in words', async () => {
    await renderTab();

    expect(screen.getByText('6 catégories')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/rechercher/i), { target: { value: 'energie' } });
    expect(screen.getByText('2 catégories sur 6')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/rechercher/i), { target: { value: 'Eau' } });
    expect(screen.getByText('2 catégories sur 6')).toBeTruthy();
  });

  it('says when no name matches', async () => {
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
describe('adding a sub-category', () => {
  it('opens the field under the parent the button names', async () => {
    await renderTab();

    await click(/^ajouter une sous-catégorie à\s«\sLoisirs\s»$/i);

    const field = screen.getByLabelText(/nom de la sous-catégorie/i) as HTMLInputElement;
    expect(field).toBeTruthy();
    // The form belongs to that parent's own list item, not to the card at large.
    const item = field.closest('li');
    expect(item?.textContent).toContain('Loisirs');
    expect(item?.textContent).not.toContain('Logement');
  });
});

describe('deleting a category', () => {
  async function openDelete(name: RegExp) {
    await click(name);
    const dialog = screen.getByRole('dialog');
    return {
      dialog,
      picker: within(dialog).getByRole('combobox', {
        name: /déplacer les opérations vers/i,
      }) as HTMLSelectElement,
    };
  }

  it('names its sub-categories and offers every destination outside the branch', async () => {
    await renderTab();
    await click(/^renommer\s«\sLogement\s»$/i);
    const { dialog, picker } = await openDelete(/^supprimer$/i);

    expect(dialog.textContent).toContain('avec ses 3 sous-catégories');
    expect([...picker.options].map((o) => o.textContent)).toEqual([
      'Les laisser sans catégorie',
      'Loisirs',
      'Loisirs > Livres et disques',
    ]);
  });

  it('moves the operations where the reader says, then says it is done', async () => {
    del.mockResolvedValue({ ok: true });
    await renderTab();
    await click(/^renommer\s«\sLoisirs\s»$/i);
    const { dialog, picker } = await openDelete(/^supprimer$/i);
    fireEvent.change(picker, { target: { value: 'home' } });
    await act(async () => {
      within(dialog)
        .getByRole('button', { name: /^supprimer$/i })
        .click();
    });
    await settle();

    expect(del).toHaveBeenCalledWith('/categories/leisure?moveTo=home');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Catégorie supprimée');
  });

  it('leaves the operations unfiled by default, and keeps the dialog on a refusal', async () => {
    del.mockRejectedValue(new ApiError(400, 'Catégorie de destination invalide'));
    await renderTab();
    await click(/^renommer\s«\sLogement\s»$/i);
    const { dialog } = await openDelete(/^supprimer$/i);
    await act(async () => {
      within(dialog)
        .getByRole('button', { name: /^supprimer$/i })
        .click();
    });
    await settle();

    expect(del).toHaveBeenCalledWith('/categories/home');
    expect(within(dialog).getByRole('alert').textContent).toBe('Catégorie de destination invalide');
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
describe('the categories on the demonstration account', () => {
  it('lets everything be read and nothing be reached', async () => {
    isDemo = true;
    const { container } = await renderTab();

    // Both cards still name themselves and still draw what they are for.
    expect(screen.getByText(i18n.t('settings:categories.rules.title'))).toBeTruthy();
    expect(screen.getAllByText('Logement').length).toBeGreaterThan(0);
    // One marker per card, and no Tab stop anywhere on the tab.
    expect(screen.getAllByText(i18n.t('demoLock.note'))).toHaveLength(2);
    expect(reachable(container)).toEqual([]);
  });

  it('changes nothing for an ordinary account', async () => {
    isDemo = false;
    const { container } = await renderTab();

    expect(container.querySelector('[inert]')).toBeNull();
    expect(screen.queryByText(i18n.t('demoLock.note'))).toBeNull();
    expect(reachable(container).length).toBeGreaterThan(0);
  });
});

describe('the rules card, by keyboard', () => {
  const RULE = { categoryId: 'water', categoryName: 'Eau', parentName: 'Logement', priority: 0 };

  it('says an unreadable priority under its box and puts the focus there', async () => {
    const { post } = await import('../../test/doubles/api');
    await renderTab();
    await pickCategory('Logement');
    fireEvent.change(screen.getByLabelText('Mot-clé'), { target: { value: 'EDF' } });
    const priority = screen.getByLabelText('Priorité') as HTMLInputElement;
    fireEvent.change(priority, { target: { value: '1,5' } });
    await act(async () => priority.form!.requestSubmit());

    expect(post).not.toHaveBeenCalledWith('/categories/rules', expect.anything());
    expect(priority.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(priority);
  });

  // The deleted row took its button, and the focus fell to the body.
  it('hands the focus to the next rule once one is deleted', async () => {
    const { del } = await import('../../test/doubles/api');
    let rules = [
      { ...RULE, id: 'r1', pattern: 'EDF' },
      { ...RULE, id: 'r2', pattern: 'VEOLIA' },
    ];
    get.mockImplementation((path: string) => {
      if (path === '/categories/rules') return Promise.resolve(rules);
      if (path === '/categories') return Promise.resolve(CATEGORIES);
      return Promise.resolve([]);
    });
    del.mockImplementation(async () => {
      rules = rules.slice(1);
    });
    await renderTab();

    const bins = () => screen.getAllByRole('button', { name: 'Supprimer la règle' });
    bins()[0]!.focus();
    await act(async () => bins()[0]!.click());
    await act(async () => screen.getByRole('button', { name: 'Supprimer la règle EDF' }).click());
    await settle();

    expect(bins()).toHaveLength(1);
    expect(document.activeElement).toBe(bins()[0]);
  });

  it('opens on twenty rules and offers the rest', async () => {
    const rules = Array.from({ length: 21 }, (_, i) => ({
      ...RULE,
      id: `r${i}`,
      pattern: `P${i}`,
    }));
    get.mockImplementation((path: string) => {
      if (path === '/categories/rules') return Promise.resolve(rules);
      if (path === '/categories') return Promise.resolve(CATEGORIES);
      return Promise.resolve([]);
    });
    await renderTab();

    const bins = () => screen.getAllByRole('button', { name: 'Supprimer la règle' });
    expect(bins()).toHaveLength(20);
    await click(/^Charger la suivante \(1 restante\)$/);
    expect(bins()).toHaveLength(21);
    expect(screen.queryByRole('button', { name: /^Charger/ })).toBeNull();
  });

  it('asks on the row before deleting a rule, and a cancel keeps it', async () => {
    const { del } = await import('../../test/doubles/api');
    del.mockClear();
    get.mockImplementation((path: string) => {
      if (path === '/categories/rules')
        return Promise.resolve([{ ...RULE, id: 'r1', pattern: 'EDF' }]);
      if (path === '/categories') return Promise.resolve(CATEGORIES);
      return Promise.resolve([]);
    });
    await renderTab();

    await act(async () => screen.getByRole('button', { name: 'Supprimer la règle' }).click());
    expect(del).not.toHaveBeenCalled();
    // The focus waits on the way back, so a second Enter does not delete.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Annuler' }));

    await act(async () => screen.getByRole('button', { name: 'Annuler' }).click());
    expect(del).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Supprimer la règle' })).toBeTruthy();
  });
});

describe('changing a rule where it sits', () => {
  const EDF = {
    id: 'r1',
    pattern: 'EDF',
    categoryId: 'water',
    categoryName: 'Eau',
    parentName: 'Logement',
    priority: 0,
  };
  async function openEdit() {
    get.mockImplementation((path: string) => {
      if (path === '/categories/rules') return Promise.resolve([EDF]);
      if (path === '/categories') return Promise.resolve(CATEGORIES);
      return Promise.resolve([]);
    });
    await renderTab();
    await click(/^Modifier la règle EDF$/);
    return screen.getByLabelText('Priorité', { selector: '#rule-priority-r1' }) as HTMLInputElement;
  }

  it('sends the new category and priority, then hands the focus back to the row', async () => {
    patch.mockResolvedValue({ ...EDF, categoryId: 'energy', priority: 4 });
    const priority = await openEdit();
    expect(priority.value).toBe('0');
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: /catégorie de la règle EDF$/i }),
    );

    await click(/catégorie de la règle EDF$/i);
    await act(async () => {
      screen.getByRole('option', { name: 'Logement > Énergie' }).click();
    });
    fireEvent.change(priority, { target: { value: '4' } });
    await act(async () => priority.form!.requestSubmit());
    await settle();

    expect(patch).toHaveBeenCalledWith('/categories/rules/r1', {
      categoryId: 'energy',
      priority: 4,
    });
    await act(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Modifier la règle EDF' }),
    );
  });

  it('refuses an unreadable priority under its box and sends nothing', async () => {
    const priority = await openEdit();
    fireEvent.change(priority, { target: { value: '1,5' } });
    await act(async () => priority.form!.requestSubmit());

    expect(patch).not.toHaveBeenCalled();
    expect(priority.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(priority);
  });

  it('leaves the rule as it was on cancel', async () => {
    await openEdit();
    await click(/^Annuler$/);

    expect(patch).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Priorité', { selector: '#rule-priority-r1' })).toBeNull();
  });
});
