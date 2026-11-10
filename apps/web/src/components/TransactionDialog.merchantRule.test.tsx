import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { get, post, patch, ApiError } = await import('../test/doubles/api');

const { TransactionDialog } = await import('./TransactionDialog');
const i18n = (await import('../i18n')).default;

type TxRow = import('../lib/movements').TxRow;

const ACCOUNTS = [{ id: 'a1', name: 'Compte courant', archived: false }];
const CATEGORIES = [
  { id: 'c-out', name: 'Loisirs et sorties', parentId: null },
  { id: 'c-resto', name: 'Restaurants et bars', parentId: 'c-out' },
  { id: 'c-daily', name: 'Vie quotidienne', parentId: null },
];

/** The operation the owner really files by hand: a newsagent, no category yet. */
const RELAY: TxRow = {
  id: 't1',
  date: '2025-09-05',
  amount: '-3.20',
  label: 'CARTE 05/09/25 RELAY 4 CB*0000',
  type: null,
  accountId: 'a1',
  accountName: 'Compte courant',
  categoryId: null,
};

type Suggestion = {
  pattern: string | null;
  otherUncategorized: number;
  existingRule: {
    id: string;
    pattern: string;
    categoryId: string;
    categoryName: string;
    parentName: string | null;
  } | null;
};

function answerWith(suggestion: Suggestion) {
  get.mockImplementation((path: string) => {
    if (path.startsWith('/transactions/rule-suggestion')) return Promise.resolve(suggestion);
    return Promise.resolve({});
  });
}

const onSaved = vi.fn();
const onClose = vi.fn();

function open(tx: TxRow | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TransactionDialog
        tx={tx}
        accounts={ACCOUNTS}
        categories={CATEGORIES}
        onClose={onClose}
        onSaved={onSaved}
      />
    </QueryClientProvider>,
  );
}

/**
 * One turn of react-query's notifier.
 *
 * It batches through `setTimeout(cb, 0)`, so the render that carries a resolved query
 * is a macrotask behind the promise: `act` alone drains the microtasks and leaves the
 * component showing what it showed before the answer arrived. This is a single tick and
 * not a poll, so nothing here spends a wall clock waiting for an assertion to come true.
 */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** Picks a category the way a reader does: open the list, click the line. */
async function pickCategory(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByLabelText('Catégorie'));
  });
  await act(async () => {
    fireEvent.click(screen.getByText(name));
  });
  // Choosing a category is what sends the offer's one request.
  await settle();
}

const save = async () => {
  await act(async () => {
    fireEvent.click(screen.getByText('Enregistrer'));
  });
};

const rulePosts = () => post.mock.calls.filter(([path]) => path === '/categories/rules');
const categorizePosts = () =>
  post.mock.calls.filter(([path]) => path === '/transactions/auto-categorize');

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * Filing a merchant by hand, once.
 *
 * An account of a few thousand operations holds nearly as many distinct merchants among
 * the ones nobody has filed, and almost all of them appear exactly once, so the value of
 * this block is not in any one row: it is that the work of filing one is kept. Filing
 * them by hand in SQL leaves nothing reusable behind.
 */
describe('the offer to remember the merchant', () => {
  it('offers a visible, editable pattern when an uncategorised operation is filed', async () => {
    answerWith({ pattern: 'RELAY', otherUncategorized: 3, existingRule: null });
    open(RELAY);
    // Nothing before a category is chosen: there is nothing to remember yet.
    expect(screen.queryByText('Retenir ce commerçant')).toBeNull();

    await pickCategory('Loisirs et sorties > Restaurants et bars');

    const offer = screen.getByRole('switch', { name: 'Retenir ce commerçant' });
    expect(offer.getAttribute('aria-checked')).toBe('true');
    // The pattern is a field, not a sentence: the extraction is a guess and the reader
    // is the one who can tell a bakery from an electronics chain.
    const field = screen.getByLabelText('Motif retenu') as HTMLInputElement;
    expect(field.value).toBe('RELAY');
    expect(field.tagName).toBe('INPUT');
    expect(field.readOnly).toBe(false);
  });

  it('creates exactly one rule, with the pattern shown, and nothing more', async () => {
    answerWith({ pattern: 'RELAY', otherUncategorized: 0, existingRule: null });
    open(RELAY);
    await pickCategory('Loisirs et sorties > Restaurants et bars');
    await save();

    expect(patch).toHaveBeenCalledWith(
      '/transactions/t1',
      expect.objectContaining({ categoryId: 'c-resto' }),
    );
    expect(rulePosts()).toEqual([
      ['/categories/rules', { pattern: 'RELAY', categoryId: 'c-resto' }],
    ]);
    // Nothing else was filed: the reader was not asked to, and there was nothing to file.
    expect(categorizePosts()).toEqual([]);
    expect(onClose).toHaveBeenCalled();
  });

  it('the rule applies to the operation that produced it', async () => {
    answerWith({ pattern: 'RELAY', otherUncategorized: 0, existingRule: null });
    open(RELAY);
    await pickCategory('Loisirs et sorties > Restaurants et bars');
    await save();

    const [, body] = rulePosts()[0]!;
    const { pattern } = body as { pattern: string };
    // The same test the API runs: the normalized label contains the pattern. A rule
    // that did not match its own operation would be worse than no rule at all.
    expect(RELAY.label.toUpperCase()).toContain(pattern);
  });

  it('refusing leaves no rule behind and changes nothing else', async () => {
    answerWith({ pattern: 'RELAY', otherUncategorized: 3, existingRule: null });
    open(RELAY);
    await pickCategory('Loisirs et sorties > Restaurants et bars');
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Retenir ce commerçant' }));
    });
    await save();

    // The operation is filed, and that is all that happened.
    expect(patch).toHaveBeenCalledTimes(1);
    expect(rulePosts()).toEqual([]);
    expect(categorizePosts()).toEqual([]);
  });

  it('counts the other uncategorised operations and files only those, on request', async () => {
    answerWith({ pattern: 'RELAY', otherUncategorized: 3, existingRule: null });
    open(RELAY);
    await pickCategory('Loisirs et sorties > Restaurants et bars');

    const others = screen.getByText(
      '3 autres opérations sans catégorie correspondent à ce motif. Les classer aussi ?',
    );
    expect(others).toBeTruthy();
    // Off by default: it writes to rows the reader is not looking at, so the count is
    // what makes it a considered click.
    const alsoFile = screen.getByRole('switch', {
      name: '3 autres opérations sans catégorie correspondent à ce motif. Les classer aussi ?',
    });
    expect(alsoFile.getAttribute('aria-checked')).toBe('false');

    await act(async () => {
      fireEvent.click(alsoFile);
    });
    await save();

    // Narrowed to this one pattern, through the endpoint the Categories page already
    // uses, which by default touches nothing that already carries a category.
    expect(categorizePosts()).toEqual([['/transactions/auto-categorize', { pattern: 'RELAY' }]]);
  });

  it('has nothing to file and nothing to offer with no other match', async () => {
    answerWith({ pattern: 'RELAY', otherUncategorized: 0, existingRule: null });
    open(RELAY);
    await pickCategory('Loisirs et sorties > Restaurants et bars');

    expect(
      screen.getByText(
        "Aucune autre opération sans catégorie ne correspond à ce motif pour l'instant.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('switch', { name: /Les classer aussi/ })).toBeNull();
  });

  it('saves the pattern the reader corrected, and not the one offered', async () => {
    answerWith({ pattern: 'BOULANGER', otherUncategorized: 0, existingRule: null });
    open({ ...RELAY, label: 'CARTE 03/01/25 BOULANGER CB*0000' });
    await pickCategory('Vie quotidienne');

    const field = screen.getByLabelText('Motif retenu');
    await act(async () => {
      fireEvent.change(field, { target: { value: 'BOULANGERI AUBEPINE' } });
      fireEvent.blur(field);
    });
    // The corrected pattern is asked about, and the count follows it.
    await settle();
    await save();

    expect(rulePosts()[0]![1]).toEqual({ pattern: 'BOULANGERI AUBEPINE', categoryId: 'c-daily' });
  });
});

/**
 * The row the reader already filed.
 *
 * A category already on a row was put there by the reader or by a rule they wrote.
 * Offering to remember it would be offering to re-decide it, and the offer's downstream
 * half writes to other rows, so the block simply never appears.
 */
describe('an operation that already carries a category', () => {
  it('receives no offer, even when its category is changed', async () => {
    answerWith({ pattern: 'RELAY', otherUncategorized: 3, existingRule: null });
    open({ ...RELAY, categoryId: 'c-resto' });
    await pickCategory('Vie quotidienne');

    expect(screen.queryByText('Retenir ce commerçant')).toBeNull();
    expect(screen.queryByLabelText('Motif retenu')).toBeNull();
    await save();
    expect(rulePosts()).toEqual([]);
    expect(categorizePosts()).toEqual([]);
  });
});

/**
 * A merchant the reader has already remembered. It will happen on a real account
 * within a week: the same shop reaches the statement under two shapes of label, and the
 * second one is filed by hand before the rule from the first has been re-run.
 */
describe('a merchant already remembered', () => {
  it('says where it is filed and offers no second rule', async () => {
    answerWith({
      pattern: 'RELAY',
      otherUncategorized: 2,
      existingRule: {
        id: 'r1',
        pattern: 'RELAY',
        categoryId: 'c-resto',
        categoryName: 'Restaurants et bars',
        parentName: 'Loisirs et sorties',
      },
    });
    open(RELAY);
    await pickCategory('Vie quotidienne');

    expect(
      screen.getByText(
        'Déjà retenu : "RELAY" classe ces opérations dans "Loisirs et sorties / Restaurants et bars".',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Retenir ce commerçant' })).toBeNull();

    await save();
    expect(rulePosts()).toEqual([]);
  });
});

/**
 * The rule refused after the operation was saved.
 *
 * Two pieces of news, and telling the reader their operation was not saved when it was
 * is the worse mistake of the two. So the save stands, the list is refreshed, and the
 * dialog stays open carrying the reason.
 */
describe('a rule refused after a successful save', () => {
  it('says the operation is saved and why the rule is not', async () => {
    answerWith({ pattern: 'RELAY', otherUncategorized: 0, existingRule: null });
    post.mockImplementation((path: string) => {
      if (path === '/categories/rules') {
        return Promise.reject(new ApiError(409, 'Ce motif est déjà enregistré.'));
      }
      return Promise.resolve({});
    });
    open(RELAY);
    await pickCategory('Loisirs et sorties > Restaurants et bars');
    await save();

    expect(onSaved).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(
      "L'opération est enregistrée, mais la règle n'a pas été créée\u202f: Ce motif est déjà enregistré.",
    );
  });
  // A new operation kept no id, so the second press posted it a second time.
  it('saves a new operation once, however often Save is pressed after the refusal', async () => {
    answerWith({ pattern: 'RELAY', otherUncategorized: 0, existingRule: null });
    post.mockImplementation((path: string) =>
      path === '/categories/rules'
        ? Promise.reject(new ApiError(409, 'Ce motif est déjà enregistré.'))
        : Promise.resolve({ id: 't9' }),
    );
    open(null);
    fireEvent.change(screen.getByLabelText('Montant'), { target: { value: '-3,20' } });
    fireEvent.change(screen.getByLabelText('Libellé'), { target: { value: RELAY.label } });
    await settle();
    await pickCategory('Loisirs et sorties > Restaurants et bars');
    await save();
    // An edit cannot move it, so the account is no longer offered.
    expect(screen.getByText('Sur le compte Compte courant')).toBeTruthy();
    await save();

    expect(post.mock.calls.filter(([path]) => path === '/transactions')).toHaveLength(1);
    expect(patch).toHaveBeenCalledWith(
      '/transactions/t9',
      expect.objectContaining({ amount: '-3.20' }),
    );
  });
});
