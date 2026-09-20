import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const get = vi.fn();
const patch = vi.fn();

vi.mock('../../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../../lib/api')>('../../lib/api');
  return {
    ...actual,
    api: {
      get: (path: string) => get(path),
      post: vi.fn(),
      patch,
      del: vi.fn(),
    },
  };
});

const { AccountSettingsTab } = await import('./AccountSettingsTab');
const i18n = (await import('../../i18n')).default;

/**
 * The terms a loan was borrowed on, as the Réglages tab lets them be stated.
 *
 * The defect this suite holds: a loan funding no property could never be given a
 * principal, a rate or a term. The property dialog wrote those three columns and no other
 * screen did, that dialog is only ever reopened for a property it is editing, so a loan
 * added from Ajouter › Emprunt -- or one whose property was deleted, or one funding a
 * SCPI -- reached the real-estate page as a card saying "il manque le capital emprunté, la
 * durée ou le jour de départ" about three facts with no door anywhere in the application. The day
 * got its door on 7 September 2026 and these are the other two: without them the date
 * alone still builds nothing, since a schedule needs all three.
 *
 * What is asserted here is the door and what goes through it. That the three columns
 * really do build a schedule once they are written is the API's answer and is held against
 * a real database, in `accounts/loan-terms-build-a-schedule.live.test.ts`.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
});

/** One loan of `/real-estate`, with nothing stated on it unless the case says so. */
function loan(over: Record<string, unknown> = {}) {
  return {
    accountId: 'acc-loan',
    name: 'Prêt conso',
    archived: false,
    remainingBalance: 12000,
    balanceAsOf: '2026-06-30',
    originalPrincipal: 0,
    ratePct: 0,
    termMonths: null,
    startDate: null,
    schedule: null,
    ...over,
  };
}

/** What `/real-estate` answers this reader, the one route that carries a loan's terms. */
function realEstate(body: { loans?: unknown[]; properties?: unknown[] } = {}) {
  get.mockImplementation((path: string) => {
    if (path === '/real-estate') {
      return Promise.resolve({
        properties: body.properties ?? [],
        loans: body.loans ?? [loan()],
        totals: { propertyValue: 0, debt: 12000, equity: -12000 },
      });
    }
    if (path === '/positions') return Promise.resolve({ positions: [] });
    return Promise.resolve([]);
  });
}

function account(over: Record<string, unknown> = {}) {
  return {
    id: 'acc-loan',
    name: 'Prêt conso',
    type: 'loan',
    institution: 'Banque du Toucan',
    currency: 'EUR',
    iban: null,
    bic: null,
    assetClass: 'other' as const,
    valueEur: '-12000.00',
    gainAbs: null,
    gainPct: null,
    costBasis: null,
    archived: false,
    openedAt: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    priceAsOf: null,
    priceAsOfByKind: {},
    balanceAsOf: '2026-06-30',
    cashEur: null,
    contributionsEur: null,
    contributionsStatedAt: null,
    unpricedHoldings: 0,
    pricedHoldings: 0,
    foreignCurrency: [],
    ...over,
  };
}

function renderTab(over: Record<string, unknown> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccountSettingsTab account={account(over) as never} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** react-query settles on a macrotask, which `act` alone never lets through. */
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/**
 * The three fields, found by the labels the property dialog already asks for them under.
 *
 * Read from the locale rather than spelled here, and from the namespace the other door
 * uses: the whole point of the card reading that namespace is that one rename moves both
 * screens, and a test carrying its own copy of the words would go on passing the day they
 * part company.
 */
const label = (key: 'principal' | 'rate' | 'term') => i18n.t(`edit.${key}`, { ns: 'realEstate' });

const box = (key: 'principal' | 'rate' | 'term') =>
  within(card()).getByLabelText<HTMLInputElement>(label(key));

async function type(key: 'principal' | 'rate' | 'term', value: string) {
  await act(async () => {
    fireEvent.change(box(key), { target: { value } });
  });
}

/* Scoped to this card: the date card one row up carries a button of the same name, and
   the tab would hand back whichever came first. */
async function save() {
  await act(async () => {
    fireEvent.click(within(card()).getByRole('button', { name: 'Enregistrer' }));
  });
  await settle();
}

/** The card, by the heading it leads with. */
const card = () =>
  screen
    .getByRole('heading', { name: i18n.t('accounts.settings.loanTerms.title', { ns: 'wealth' }) })
    .closest('.rounded-card') as HTMLElement;

beforeEach(() => {
  get.mockReset();
  patch.mockReset();
  patch.mockResolvedValue({});
  realEstate();
});

describe('the terms of a loan that funds no property', () => {
  it('states the three of them on the account itself', async () => {
    renderTab();
    await settle();

    await type('principal', '200000');
    await type('rate', '2,4');
    await type('term', '240');
    await save();

    expect(patch).toHaveBeenCalledWith('/accounts/acc-loan', {
      loanOriginalPrincipal: '200000',
      // A comma is how a French keyboard types a decimal, and it must not reach a route
      // that takes the digits as text.
      loanRatePct: '2.4',
      // A count of months and not an amount: the column is an Int and the route refuses a
      // string there.
      loanTermMonths: 240,
    });
    expect(card().querySelector('[role="status"]')?.textContent).toContain('enregistrées');
  });

  /* The card opens on what the loan carries, so correcting one term does not mean retyping
     the two the reader agrees with -- and only what moved is sent. An untouched Enregistrer
     writing three columns would restate figures over a row the property dialog may have
     moved since this tab was opened. */
  it('opens on the stored terms and sends only the one that moved', async () => {
    realEstate({
      loans: [loan({ originalPrincipal: 200000, ratePct: 2.4, termMonths: 240 })],
    });
    renderTab();
    await settle();

    expect(box('principal').value).toBe('200000');
    expect(box('rate').value).toBe('2.4');
    expect(box('term').value).toBe('240');

    await type('term', '300');
    await save();

    expect(patch).toHaveBeenCalledWith('/accounts/acc-loan', { loanTermMonths: 300 });
  });

  it('writes nothing, and says so, when nothing was touched', async () => {
    realEstate({
      loans: [loan({ originalPrincipal: 200000, ratePct: 2.4, termMonths: 240 })],
    });
    renderTab();
    await settle();

    await save();

    expect(patch).not.toHaveBeenCalled();
    expect(card().querySelector('[role="status"]')?.textContent).toBeTruthy();
  });

  /**
   * A field left blank keeps what is on record, and the card says so.
   *
   * Not a choice this screen makes: the route has no way to empty these three columns, so
   * a blank box has nowhere to send. What it must never do is read as an erasure that then
   * silently does not happen.
   */
  it('leaves a term alone when its box is emptied, and says what a blank box does', async () => {
    realEstate({
      loans: [loan({ originalPrincipal: 200000, ratePct: 2.4, termMonths: 240 })],
    });
    renderTab();
    await settle();

    expect(card().textContent).toContain('Un champ laissé vide garde ce qui est enregistré.');

    await type('rate', '');
    await type('term', '300');
    await save();

    expect(patch).toHaveBeenCalledWith('/accounts/acc-loan', { loanTermMonths: 300 });
  });

  /* Each refusal names the field it is about, with the very label drawn over the box: one
     400 answering for all three would leave the reader to guess which figure was refused. */
  it.each([
    ['principal', 'deux cents mille'],
    ['rate', '120'],
    ['term', '20,5'],
  ] as const)('refuses what the column cannot hold, and names the field: %s', async (key, bad) => {
    renderTab();
    await settle();

    await type(key, bad);
    await save();

    expect(patch).not.toHaveBeenCalled();
    expect(card().querySelector('[role="alert"]')?.textContent).toContain(label(key));
  });

  /**
   * The card is withheld where the property dialog is already the door, and offered where
   * it is not.
   *
   * Asked of what that dialog actually does with THIS loan rather than of the account's
   * type: that page draws an edit button on the walls it lists and on nothing else, so a
   * loan funding a flat is edited there, while a loan funding a SCPI has no door at all --
   * paper real estate left that page for its own category and the dialog that created it
   * is never reopened. `/real-estate` names the property behind each loan, which is what
   * lets this be a reading of the other screen's rule instead of a guess.
   */
  it.each([
    ['appartement', false],
    ['scpi', true],
  ])('offers the card next to a %s: %s', async (kind, offered) => {
    realEstate({
      loans: [loan()],
      properties: [
        {
          accountId: 'acc-prop',
          name: 'Studio',
          kind,
          loan: loan(),
          archived: false,
          institution: null,
          openedAt: null,
          areaSqm: null,
          address: null,
          builtYear: null,
          value: 250000,
          balanceAsOf: null,
          equity: 238000,
          ltv: 4.8,
          details: null,
        },
      ],
    });
    renderTab();
    await settle();

    expect(
      screen.queryByRole('heading', {
        name: i18n.t('accounts.settings.loanTerms.title', { ns: 'wealth' }),
      }) !== null,
    ).toBe(offered);
  });

  /* Every other account is left alone, and not merely undrawn: the route that answers a
     loan's terms is asked of a loan and of nothing else. */
  it('asks the loan route on a loan and on no other account', async () => {
    renderTab({ type: 'savings', assetClass: 'cash' });
    await settle();

    expect(
      screen.queryByRole('heading', {
        name: i18n.t('accounts.settings.loanTerms.title', { ns: 'wealth' }),
      }),
    ).toBeNull();
    expect(get).not.toHaveBeenCalledWith('/real-estate');
  });

  /* A closed account is read and never written, which is the rule the whole tab keeps. */
  it('reads the terms of an archived loan without offering to change them', async () => {
    realEstate({
      loans: [loan({ archived: true, originalPrincipal: 200000, ratePct: 2.4, termMonths: 240 })],
    });
    renderTab({ archived: true });
    await settle();

    expect(card().textContent).toContain('240');
    expect(card().querySelector('input')).toBeNull();
  });
});
