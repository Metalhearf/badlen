import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const { get, post, patch } = await import('../../test/doubles/api');

const { PropertyEditDialog } = await import('./PropertyEditDialog');
const i18n = (await import('../../i18n')).default;

/**
 * The two dates of this dialog, refused before the first request.
 *
 * This form writes the loan and then the property, so a mistyped year is refused by the
 * route AFTER the loan has been saved and its balance recomputed: an error above two
 * writes that did land. And a day the calendar does not have is stored as the next one,
 * with the whole schedule shifted by an instalment.
 *
 * What is asserted here is therefore the CONDITION: nothing is sent. The rules are not
 * this screen's, they come from `openingDateProblem`, the same function the Réglages card
 * asks, so the reader meets the same answer by whichever door they come in.
 *
 * The third rule is the one this dialog confused: an empty field asks for the date to be
 * removed, a half-typed field is a date being typed. Arriving as one, the second erases
 * the column. The last three cases hold the distinction in both directions.
 */

function renderDialog(
  property: Parameters<typeof PropertyEditDialog>[0]['property'] = null,
  hooks: { onSaved?: () => void; onClose?: () => void } = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PropertyEditDialog
        property={property}
        onClose={hooks.onClose ?? (() => {})}
        onSaved={hooks.onSaved ?? (() => {})}
        inline
      />
    </QueryClientProvider>,
  );
}

/** A flat already on file, with the loan that funds it. */
function flat() {
  return {
    accountId: 'acc-flat',
    name: 'Appartement',
    institution: 'Banque du Toucan',
    openedAt: '2015-01-15',
    kind: 'appartement',
    areaSqm: 68,
    address: '3 rue des Lilas',
    builtYear: 1974,
    value: 300000,
    balanceAsOf: '2026-01-01',
    equity: 100000,
    ltv: null,
    details: null,
    loan: {
      accountId: 'acc-loan',
      name: 'Prêt immobilier',
      originalPrincipal: 200000,
      ratePct: 2.4,
      termMonths: 240,
      startDate: '2015-01-15',
      remainingBalance: 142350.5,
    },
  } as unknown as Parameters<typeof PropertyEditDialog>[0]['property'];
}

/** A backspace, as a browser emits one: one character less. */
async function backspace(id: string) {
  const box = document.querySelector(id) as HTMLInputElement;
  await act(async () => {
    fireEvent.change(box, { target: { value: box.value.slice(0, -1) } });
  });
}

async function typeInto(id: string, value: string) {
  await act(async () => {
    fireEvent.change(document.querySelector(id) as HTMLInputElement, { target: { value } });
  });
}

async function press(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
    await new Promise((r) => setTimeout(r, 0));
  });
}

const save = () => press(i18n.t('realEstate:edit.save'));

const alert = () => screen.getByRole('alert').textContent ?? '';

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('the dates of the real-estate dialog', () => {
  it('writes nothing when the acquisition date is in the future', async () => {
    renderDialog();
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    const typed = `01/06/${nextYear.getFullYear()}`;

    await typeInto('#pe-name', 'Appartement');
    await typeInto('#pe-opened', typed);
    await save();

    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(alert()).toContain("date d'acquisition");
  });

  /* The loan's start date may be ahead, a first instalment next month being the ordinary
     case, but it may not be a day that does not exist. The principal is typed, so a loan
     really starts and this date is part of it. */
  it('writes nothing when the start of the loan is not a day of the calendar', async () => {
    renderDialog();

    await typeInto('#pe-name', 'Appartement');
    await typeInto('#pe-principal', '200000');
    await typeInto('#pe-start', '29/02/2026');
    await save();

    expect(post).not.toHaveBeenCalled();
    // Two date fields in this dialog: the refusal says which one is at fault.
    expect(alert()).toContain('Début du prêt');
    expect(alert()).toContain("n'existe pas");
  });

  /**
   * The same impossible day, with no principal: no loan starts.
   *
   * The Prêt block is always drawn on creation, and `saveProperty` skips it entirely when
   * the principal is empty, so this date would never be sent. Refusing on it stops a
   * property being saved over a date nobody writes.
   */
  it('saves a property with no loan even when the loan start is not a real day', async () => {
    post.mockResolvedValue({ id: 'acc-flat' });
    renderDialog();

    await typeInto('#pe-name', 'Appartement');
    await typeInto('#pe-value', '300000');
    await typeInto('#pe-start', '31/11/2025');
    await save();

    expect(post.mock.calls.filter((c) => c[0] === '/accounts')).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('saves a past acquisition and a future instalment in the ordinary way', async () => {
    post.mockResolvedValue({ id: 'acc-flat' });
    get.mockResolvedValue({ properties: [], loans: [], totals: {} });
    renderDialog();
    const next = new Date(Date.now() + 30 * 86_400_000);
    const start = `${String(next.getDate()).padStart(2, '0')}/${String(
      next.getMonth() + 1,
    ).padStart(2, '0')}/${next.getFullYear()}`;

    await typeInto('#pe-name', 'Appartement');
    await typeInto('#pe-opened', '15/01/2015');
    await typeInto('#pe-principal', '200000');
    await typeInto('#pe-term', '240');
    await typeInto('#pe-start', start);
    await save();

    expect(post.mock.calls.filter((c) => c[0] === '/accounts')).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  /**
   * An incomplete entry is not a request to erase.
   *
   * `DateField` answers `''` for anything it cannot read, and an empty date sent as is
   * reads at the route as an order to clear the column. A reader who opens Début du prêt
   * to check the day, leaves "15/01" and saves would erase the loan's start date: the
   * whole schedule of /immobilier goes, and the screen announces a successful save. The
   * two gestures are told apart, and the sentence on the Réglages card is what says so.
   */
  it('refuses a half-typed entry rather than erasing the date', async () => {
    renderDialog(flat());

    await typeInto('#pe-start', '15/01');
    await save();

    expect(patch).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    // And the refusal names which of the two fields is at fault.
    expect(alert()).toContain('Début du prêt');
    expect(alert()).toContain('date complète');
  });

  /* The same refusal on the dialog's other date, which nothing guarded. */
  it('refuses a half-typed acquisition rather than erasing the date', async () => {
    renderDialog(flat());

    await typeInto('#pe-opened', '15/01');
    await save();

    expect(patch).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(alert()).toContain("Date d'acquisition");
    expect(alert()).toContain('date complète');
  });

  /**
   * On creation the Prêt block is always drawn and the reader may type in it without
   * wanting a loan. So the refusal on the start date only holds when a loan really
   * starts: `saveProperty` skips the whole block when the principal is empty, the date is
   * never sent, and refusing on it would stop a property being saved.
   */
  it('saves a property with no loan even when the loan start was left half typed', async () => {
    post.mockResolvedValue({ id: 'acc-flat' });
    renderDialog();

    await typeInto('#pe-name', 'Appartement');
    await typeInto('#pe-value', '300000');
    await typeInto('#pe-start', '15/01');
    await save();

    expect(post.mock.calls.filter((c) => c[0] === '/accounts')).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  /**
   * The real gesture, and both halves of the rule on one path.
   *
   * A reader removing the acquisition date presses Backspace rather than select-all then
   * delete. On the first press the ISO day falls to `''`, and a field that cleared itself
   * on screen at that point shows the reader the empty box they wanted, refuses the save
   * over a field showing nothing, and leaves no way out, Backspace in an already empty box
   * emitting no event. So the field keeps what is under the cursor, and only once it is
   * empty for real does empty mean what it always means here: the way to remove a date,
   * this dialog having no button for it.
   */
  it('refuses mid-way then erases once the field is empty, backspace after backspace', async () => {
    get.mockResolvedValue({ properties: [], loans: [], totals: {} });
    renderDialog(flat());
    const box = () => document.querySelector('#pe-opened') as HTMLInputElement;
    // The notation is the one the reader picked, here the default.
    expect(box().value).toBe('15 janv. 2015');

    await backspace('#pe-opened');
    expect(box().value).toBe('15 janv. 201');
    await save();
    expect(patch).not.toHaveBeenCalled();
    expect(alert()).toContain("Date d'acquisition");

    while (box().value !== '') await backspace('#pe-opened');
    await save();

    expect(patch).toHaveBeenCalledWith(
      '/accounts/acc-flat',
      expect.objectContaining({ openedAt: '' }),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('the figures of the real-estate dialog', () => {
  it('reads an amount the way the page prints it, and a rate with a comma', async () => {
    post.mockResolvedValue({ id: 'acc-flat' });
    get.mockResolvedValue({ properties: [], loans: [], totals: {} });
    renderDialog(flat());

    await typeInto('#pe-value', '312\u202f500,50 €');
    await typeInto('#pe-rate', '2,35');
    await typeInto('#pe-purchase', '250 000');
    await save();

    expect(screen.queryByRole('alert')).toBeNull();
    expect(post).toHaveBeenCalledWith('/accounts/acc-flat/balance', { balance: '312500.50' });
    expect(patch).toHaveBeenCalledWith(
      '/accounts/acc-loan',
      expect.objectContaining({ loanRatePct: '2.35' }),
    );
    expect(patch).toHaveBeenCalledWith(
      '/accounts/acc-flat',
      expect.objectContaining({ details: expect.objectContaining({ purchasePrice: 250000 }) }),
    );
  });

  it('refuses a count it would have to guess, before the first write', async () => {
    renderDialog(flat());

    await typeInto('#pe-rooms', '1 200');
    await save();

    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(alert()).toBe('Pièces\u202f: saisissez un nombre entier, comme 3.');
  });
});

/**
 * The state this dialog had no way of showing: the property is written and its loan's
 * first balance is not.
 *
 * Stating that balance is the last of six requests. Chained to the five before it, a
 * /real-estate answering 502 closes nothing, refreshes nothing and prints "nothing was
 * saved" over an account that exists, from which the reader's only move is to press
 * Enregistrer again and own the property twice. What is asserted
 * here is that condition, never the happy path: the write is reported, the list behind
 * the dialog is refreshed, and pressing again writes no second property.
 */
describe('a property whose loan balance could not be stated', () => {
  function creating(onSaved = vi.fn(), onClose = vi.fn()) {
    const created = ['acc-flat', 'acc-loan'];
    post.mockImplementation((path: string) =>
      Promise.resolve(path === '/accounts' ? { id: created.shift() } : {}),
    );
    get.mockRejectedValue(new Error('502'));
    renderDialog(null, { onSaved, onClose });
    return { onSaved, onClose };
  }

  async function fillAndSave() {
    await typeInto('#pe-name', 'Appartement');
    await typeInto('#pe-value', '300000');
    await typeInto('#pe-opened', '15/01/2015');
    await typeInto('#pe-principal', '200000');
    await typeInto('#pe-term', '240');
    await typeInto('#pe-start', '15/01/2015');
    await save();
  }

  it('says both facts instead of announcing a failed save', async () => {
    creating();

    await fillAndSave();

    expect(post.mock.calls.filter((c) => c[0] === '/accounts')).toHaveLength(2);
    expect(alert()).toContain('capital restant dû');
    expect(alert()).toContain('le prêt compte pour zéro');
  });

  it('refreshes the screen behind it, and does not close over the message', async () => {
    const { onSaved, onClose } = creating();

    await fillAndSave();

    expect(onSaved).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('replays the one step left instead of writing a second property', async () => {
    creating();
    await fillAndSave();

    await press(i18n.t('realEstate:edit.retry'));

    expect(post.mock.calls.filter((c) => c[0] === '/accounts')).toHaveLength(2);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('closes once the replayed step lands', async () => {
    const { onClose } = creating();
    await fillAndSave();
    get.mockResolvedValue({
      properties: [],
      loans: [{ accountId: 'acc-loan', schedule: { modelledBalance: 142350.5 } }],
      totals: {},
    });

    await press(i18n.t('realEstate:edit.retry'));

    expect(post.mock.calls.filter((c) => c[0] === '/accounts/acc-loan/balance')).toHaveLength(1);
    expect(onClose).toHaveBeenCalled();
  });
});

// Six requests in a row: a refusal after the first left a property behind and a second on the next press.
describe('a property creation refused half way', () => {
  it('resumes on the accounts it wrote, and writes no second property', async () => {
    const { ApiError } = await import('../../test/doubles/api');
    const created = ['acc-flat', 'acc-loan'];
    post.mockImplementation((path: string) =>
      Promise.resolve(path === '/accounts' ? { id: created.shift() } : {}),
    );
    patch.mockImplementation((path: string, body?: unknown) =>
      path === '/accounts/acc-loan' && (body as { loanRatePct?: string }).loanRatePct === '350'
        ? Promise.reject(new ApiError(400, 'Le taux doit être compris entre 0 et 100.'))
        : Promise.resolve({}),
    );
    get.mockResolvedValue({ properties: [], loans: [], totals: {} });
    const onSaved = vi.fn();
    renderDialog(null, { onSaved });
    await typeInto('#pe-name', 'Appartement');
    await typeInto('#pe-value', '300000');
    await typeInto('#pe-principal', '200000');
    await typeInto('#pe-rate', '350');
    await typeInto('#pe-term', '240');
    await save();
    expect(alert()).toContain('compris entre 0 et 100');
    expect(onSaved).toHaveBeenCalled();

    await typeInto('#pe-rate', '3,5');
    await save();

    expect(post.mock.calls.filter((c) => c[0] === '/accounts')).toHaveLength(2);
    expect(patch).toHaveBeenLastCalledWith(
      '/accounts/acc-loan',
      expect.objectContaining({ loanRatePct: '3.5', linkedAccountId: 'acc-flat' }),
    );
  });

  it('cuts the loan name it derives to the length the route takes', async () => {
    const created = ['acc-flat', 'acc-loan'];
    post.mockImplementation((path: string) =>
      Promise.resolve(path === '/accounts' ? { id: created.shift() } : {}),
    );
    get.mockResolvedValue({ properties: [], loans: [], totals: {} });
    renderDialog();
    await typeInto('#pe-name', 'A'.repeat(78));
    await typeInto('#pe-principal', '200000');
    await save();

    const loan = post.mock.calls.filter((c) => c[0] === '/accounts')[1]![1] as { name: string };
    expect(loan.name).toBe(`Prêt ${'A'.repeat(75)}`);
  });
});
