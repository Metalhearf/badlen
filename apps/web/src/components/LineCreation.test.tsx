import { beforeEach, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { decimalInput, optionalDecimalInput } from '../lib/decimal';

installLocalStorage();

const { post, patch, ApiError } = await import('../test/doubles/api');
const { adoptServerPreferences, PREF_LANG_KEY } = await import('../lib/preferences');

beforeEach(() => {
  post.mockResolvedValue({ id: 'acc-new' });
  patch.mockResolvedValue({});
});

const { AddEtfCard } = await import('./add/AddEtfCard');
const { AddCryptoCard } = await import('./add/AddCryptoCard');
const { AddManualCard } = await import('./add/AddManualCard');
const { AddObjectCard } = await import('./add/AddObjectCard');

/**
 * What the add forms put on the wire.
 *
 * A card that calls `Number()` on what was typed before posting it loses precision. On a
 * balance in euros that is invisible; on a quantity of coins it is the difference between
 * the line the reader entered and the line they then have to repair. These tests read the
 * body that reaches `api.post`, which is the only place that loss is visible from the
 * browser.
 */

const accounts = [
  { id: 'acc-pea', name: 'Mon plan', type: 'pea', archived: false },
  { id: 'acc-wallet', name: 'Grimoire', type: 'crypto_wallet', archived: false },
] as never;

/** A router around the cards: two of them answer a save with a link to /patrimoine. */
function wrap(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The form fields carry a `name`: fill by it, so the test does not depend on wording. */
function fill(values: Record<string, string>) {
  for (const [name, value] of Object.entries(values)) {
    const input = document.querySelector(`[name="${name}"]`) as HTMLInputElement;
    expect(input, `champ ${name}`).not.toBeNull();
    fireEvent.change(input, { target: { value } });
  }
}

async function submit() {
  const form = document.querySelector('form')!;
  await act(async () => {
    fireEvent.submit(form);
  });
}

const bodyOf = (path: string): Record<string, unknown> =>
  post.mock.calls.find((c) => c[0] === path)![1] as Record<string, unknown>;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

describe('what an add form puts on the wire', () => {
  it('sends an eighteen-decimal quantity exactly as it was typed', async () => {
    wrap(<AddEtfCard accounts={accounts} onDone={() => {}} presetAccountId="acc-pea" />);
    fill({
      isin: 'ZZTESTETF018',
      quantity: '0.123456789012345678',
      cost: '15000.50',
      fees: '12.50',
      ter: '0.22',
    });
    await submit();
    expect(bodyOf('/accounts/acc-pea/holdings')).toEqual({
      isin: 'ZZTESTETF018',
      quantity: '0.123456789012345678',
      costBasis: '15000.50',
      feesTotal: '12.50',
      ter: '0.22',
    });
  });

  it('leaves the empty optional fields absent rather than sending a zero', async () => {
    wrap(<AddCryptoCard accounts={accounts} onDone={() => {}} presetAccountId="acc-wallet" />);
    fill({ symbol: 'sol', quantity: '2.5', cost: '' });
    await submit();
    expect(bodyOf('/accounts/acc-wallet/crypto-holding')).toEqual({
      symbol: 'sol',
      quantity: '2.5',
      costBasis: undefined,
    });
  });

  it('writes to an owned account only, whatever account a link names', async () => {
    const crafted = '../auth/sessions/revoke-others?';
    wrap(<AddCryptoCard accounts={accounts} onDone={() => {}} presetAccountId={crafted} />);
    fill({ symbol: 'BTC', quantity: '1' });
    await submit();
    cleanup();
    wrap(<AddEtfCard accounts={accounts} onDone={() => {}} presetAccountId={crafted} />);
    fill({ isin: 'ZZTESTETF018', quantity: '1' });
    await submit();
    expect(post.mock.calls.map((c) => c[0])).toEqual([
      '/accounts/acc-wallet/crypto-holding',
      '/accounts/acc-pea/holdings',
    ]);
  });

  it("sends a manual account's balance as a string, and nothing at all when empty", async () => {
    wrap(<AddManualCard onDone={() => {}} presetType="savings" />);
    fill({ name: 'Livret', balance: '12345.67' });
    await submit();
    expect(bodyOf('/accounts/acc-new/balance')).toEqual({ balance: '12345.67' });

    cleanup();
    vi.clearAllMocks();
    wrap(<AddManualCard onDone={() => {}} presetType="savings" />);
    fill({ name: 'Livret vide' });
    await submit();
    // `Number('')` is 0, not NaN, so an untouched field would open the account with a
    // dated balance of zero euros: a point in the history the reader never entered.
    expect(post.mock.calls.map((c) => c[0])).toEqual(['/accounts']);
  });

  it('reads a French balance, and creates nothing over one it would have to guess', async () => {
    wrap(<AddManualCard onDone={() => {}} presetType="savings" />);
    fill({ name: 'Livret', balance: '1\u202f234,56\u00a0€' });
    await submit();
    expect(bodyOf('/accounts/acc-new/balance')).toEqual({ balance: '1234.56' });

    cleanup();
    vi.clearAllMocks();
    wrap(<AddManualCard onDone={() => {}} presetType="savings" />);
    fill({ name: 'Livret', balance: '1.234,56' });
    await submit();
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(
      'Solde (€)\u202f: saisissez un montant, deux décimales au plus, comme 1 234,56.',
    );
  });

  it('reads the balance the English way when the reader chose English', async () => {
    localStorage.setItem(PREF_LANG_KEY, 'en');
    adoptServerPreferences({ lang: 'en' });
    await i18n.changeLanguage('en');
    try {
      wrap(<AddManualCard onDone={() => {}} presetType="savings" />);
      fill({ name: 'Savings', balance: '6,000' });
      await submit();
      expect(bodyOf('/accounts/acc-new/balance')).toEqual({ balance: '6000' });

      cleanup();
      vi.clearAllMocks();
      wrap(<AddManualCard onDone={() => {}} presetType="savings" />);
      fill({ name: 'Savings', balance: '12,50' });
      await submit();
      expect(post).not.toHaveBeenCalled();
      expect(screen.getByRole('alert').textContent).toBe(
        'Balance (€): enter an amount, two decimals at most, like 1234.56.',
      );
    } finally {
      localStorage.setItem(PREF_LANG_KEY, 'fr');
      adoptServerPreferences({ lang: 'fr' });
      await i18n.changeLanguage('fr');
    }
  });

  /**
   * The purchase date travels WITH the creation, and a refusal does not empty the form.
   *
   * Sent in a PATCH afterwards, a mistyped year (2027 for 2026) is refused by the route
   * over an account that already exists: a bar with no details, no balance and no date
   * stays in the database, the form is empty, and a second attempt leaves a second one.
   * One request carries both, and the form empties only once the creation is accepted.
   */
  it('creates the object and its purchase date in one request', async () => {
    wrap(<AddObjectCard onDone={() => {}} presetCategory="metaux" />);
    fill({ name: "Louis d'or 20F", quantity: '1', unitValue: '450' });
    await act(async () => {
      fireEvent.change(document.querySelector('#o-date') as HTMLInputElement, {
        target: { value: '12/04/2021' },
      });
    });
    await submit();

    expect(bodyOf('/accounts')).toEqual({
      name: "Louis d'or 20F",
      type: 'object',
      openedAt: '2021-04-12',
    });
    expect(patch.mock.calls[0]![1]).not.toHaveProperty('openedAt');
  });

  it('keeps what was typed when the creation is refused', async () => {
    post.mockRejectedValueOnce(new ApiError(400, 'Cette date ne peut pas être dans le futur.'));
    wrap(<AddObjectCard onDone={() => {}} presetCategory="metaux" />);
    fill({ name: "Louis d'or 20F", quantity: '3', unitValue: '450' });
    await submit();

    expect(document.body.textContent).toContain('futur');
    // Nothing to type again: the reader corrects the field at fault and sends.
    expect((document.querySelector('[name="name"]') as HTMLInputElement).value).toBe(
      "Louis d'or 20F",
    );
    expect((document.querySelector('[name="quantity"]') as HTMLInputElement).value).toBe('3');
  });

  it('multiplies the quantity by the unit value without going through a float', async () => {
    wrap(<AddObjectCard onDone={() => {}} presetCategory="metaux" />);
    // 3 x 0.1 is 0.30000000000000004 through doubles, and that is what a double would
    // post as the opening balance of a collection.
    fill({ name: 'Pieces', quantity: '3', unitValue: '0.1', purchasePrice: '0.29' });
    await submit();
    expect(bodyOf('/accounts/acc-new/balance')).toEqual({ balance: '0.3' });
    expect(patch.mock.calls[0]![1]).toMatchObject({ costBasis: '0.29' });
  });
});

describe('what an add form keeps when the server answers', () => {
  const forms: {
    name: string;
    card: () => React.ReactNode;
    values: Record<string, string>;
    date?: string;
  }[] = [
    {
      name: 'fund',
      card: () => <AddEtfCard accounts={accounts} onDone={() => {}} presetAccountId="acc-pea" />,
      values: { isin: 'ZZTESTETF018', quantity: '12', cost: '85.40', fees: '2', ter: '0.2' },
      date: '#e-entry',
    },
    {
      name: 'coin',
      card: () => (
        <AddCryptoCard accounts={accounts} onDone={() => {}} presetAccountId="acc-wallet" />
      ),
      values: { symbol: 'BTC', quantity: '0.5', cost: '20000' },
      date: '#c-entry',
    },
    {
      name: 'manual account',
      card: () => <AddManualCard onDone={() => {}} presetType="savings" />,
      values: { name: 'Livret', institution: 'Banque', balance: '1200' },
    },
  ];
  const valueOf = (selector: string) =>
    (document.querySelector(selector) as HTMLInputElement).value;

  async function fillAll(form: (typeof forms)[number]) {
    fill(form.values);
    if (form.date) {
      await act(async () => {
        fireEvent.change(document.querySelector(form.date!)!, { target: { value: '12/04/2021' } });
      });
    }
  }

  it.each(forms)('keeps every field of the $name form when it is refused', async (form) => {
    post.mockRejectedValueOnce(new ApiError(400, 'Refusé par le serveur.'));
    wrap(form.card());
    await fillAll(form);
    await submit();

    expect(document.body.textContent).toContain('Refusé par le serveur.');
    for (const [name, value] of Object.entries(form.values)) {
      expect(valueOf(`[name="${name}"]`), name).toBe(value);
    }
    if (form.date) expect(valueOf(form.date)).toBe('12/04/2021');
  });

  it.each(forms)('empties the $name form once it is accepted', async (form) => {
    wrap(form.card());
    await fillAll(form);
    await submit();

    for (const name of Object.keys(form.values)) expect(valueOf(`[name="${name}"]`), name).toBe('');
    if (form.date) expect(valueOf(form.date)).toBe('');
  });
});

describe('the normalisation of what was typed', () => {
  it('accepts a comma, a missing leading zero and a trailing separator', () => {
    expect(decimalInput('12,50', 'fr')).toBe('12.50');
    expect(decimalInput('.5', 'fr')).toBe('0.5');
    expect(decimalInput('12.', 'fr')).toBe('12');
    expect(decimalInput('-1 234', 'fr')).toBe('-1234');
    expect(decimalInput('  42  ', 'fr')).toBe('42');
  });

  it('answers absent for an empty field, and zero only where zero means empty', () => {
    expect(decimalInput('', 'fr')).toBeUndefined();
    expect(decimalInput('   ', 'fr')).toBeUndefined();
    expect(decimalInput('0', 'fr')).toBe('0');
    expect(optionalDecimalInput('0', 'fr')).toBeUndefined();
    expect(optionalDecimalInput('0.00', 'fr')).toBeUndefined();
    expect(optionalDecimalInput('0.01', 'fr')).toBe('0.01');
  });

  it('guesses nothing about what is not a number', () => {
    // The API refuses it and the card shows the refusal, which is what a typed word
    // deserves; guessing here would put back the silent alteration being removed.
    expect(decimalInput('beaucoup', 'fr')).toBe('beaucoup');
  });
});

/**
 * The notice that sends a reader off to create a container, and the wait it must not be
 * printed over.
 *
 * `Add` reads the accounts with a query, and handing the cards `accounts ?? []` tells the
 * reader who owns no envelope apart from the reader whose envelopes have not arrived
 * nowhere: opening "Ajouter des titres" would answer, for as long as `GET /accounts`
 * takes, that a PEA has to be created first, to a reader holding one.
 *
 * The prop is the list or nothing, and nothing means the answer is still on the wire.
 */
describe('what an add form says before it has the list of accounts', () => {
  it('does not send the reader off to create an account that may already exist', () => {
    wrap(<AddEtfCard accounts={undefined} onDone={() => {}} />);

    expect(document.body.textContent).not.toContain(i18n.t('wealth:addEtf.noTarget'));
    expect(document.body.textContent).toContain(i18n.t('wealth:addLine.loadingAccounts'));
  });

  it('does not send the reader off to create a wallet that may already exist', () => {
    wrap(<AddCryptoCard accounts={undefined} onDone={() => {}} />);

    expect(document.body.textContent).not.toContain(i18n.t('wealth:addCrypto.noTarget'));
  });

  it('says so as soon as the answer is in and carries no account', () => {
    wrap(<AddEtfCard accounts={[]} onDone={() => {}} />);

    expect(document.body.textContent).toContain(i18n.t('wealth:addEtf.noTarget'));
  });
});

// They used to file the line under the first account of the list, which nobody had picked.
describe('the account a line lands in', () => {
  const two = [
    { id: 'acc-pea', name: 'Mon plan', type: 'pea', archived: false },
    { id: 'acc-cto', name: 'Mon compte-titres', type: 'cto', archived: false },
    { id: 'w1', name: 'Grimoire', type: 'crypto_wallet', archived: false },
    { id: 'w2', name: 'Coffre', type: 'crypto_wallet', archived: false },
  ] as never;

  it.each([
    ['fund', () => <AddEtfCard accounts={two} onDone={() => {}} />],
    ['coin', () => <AddCryptoCard accounts={two} onDone={() => {}} />],
  ])('is refused unpicked among several, under the picker (%s)', async (_kind, card) => {
    wrap(card());
    fill({ quantity: '1' });
    await submit();

    expect(post).not.toHaveBeenCalled();
    const picker = document.querySelector('[aria-haspopup="listbox"]')!;
    expect(picker.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(picker.getAttribute('aria-describedby')!)!.textContent).toBe(
      'Compte de destination : faites un choix dans la liste.',
    );
  });

  it('goes without saying when there is only one', async () => {
    post.mockResolvedValue({});
    wrap(<AddCryptoCard accounts={accounts} onDone={() => {}} />);
    fill({ symbol: 'BTC', quantity: '1' });
    await submit();

    expect(post.mock.calls[0]![0]).toBe('/accounts/acc-wallet/crypto-holding');
  });
});
