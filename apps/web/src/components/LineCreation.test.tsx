import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { decimalInput, optionalDecimalInput } from '../lib/decimal';

installLocalStorage();

const post = vi.fn().mockResolvedValue({ id: 'acc-new' });
const patch = vi.fn().mockResolvedValue({});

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
    get: vi.fn(),
    post: (path: string, body?: unknown) => post(path, body),
    patch: (path: string, body?: unknown) => patch(path, body),
    del: vi.fn(),
  },
  ApiError: FakeApiError,
}));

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

describe('Ce qu un formulaire d ajout met sur le fil', () => {
  it('envoie une quantite de dix-huit decimales telle qu elle a ete tapee', async () => {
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

  it('laisse absents les champs facultatifs vides plutot que d envoyer un zero', async () => {
    wrap(<AddCryptoCard accounts={accounts} onDone={() => {}} presetAccountId="acc-wallet" />);
    fill({ symbol: 'sol', quantity: '2.5', cost: '' });
    await submit();
    expect(bodyOf('/accounts/acc-wallet/crypto-holding')).toEqual({
      symbol: 'sol',
      quantity: '2.5',
      costBasis: undefined,
    });
  });

  it('envoie le solde d un compte manuel en chaine, et rien du tout s il est vide', async () => {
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

  /**
   * La date d'achat voyage AVEC la creation, et le refus ne vide plus le formulaire.
   *
   * Envoyee dans le PATCH qui suivait, une annee mal tapee -- 2027 pour 2026 -- etait
   * refusee par la route au-dessus d'un compte deja cree: un lingot sans details, sans
   * solde et sans date restait en base, le formulaire etait vide, et un second essai en
   * laissait un deuxieme. Une seule requete porte les deux, et le formulaire n'est vide
   * qu'une fois la creation acceptee.
   */
  it('cree l objet et sa date d achat dans la meme requete', async () => {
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

  it('garde ce qui a ete tape quand la creation est refusee', async () => {
    post.mockRejectedValueOnce(new FakeApiError(400, 'Cette date ne peut pas être dans le futur.'));
    wrap(<AddObjectCard onDone={() => {}} presetCategory="metaux" />);
    fill({ name: "Louis d'or 20F", quantity: '3', unitValue: '450' });
    await submit();

    expect(document.body.textContent).toContain('futur');
    // Rien a retaper: le lecteur corrige le champ fautif et renvoie.
    expect((document.querySelector('[name="name"]') as HTMLInputElement).value).toBe(
      "Louis d'or 20F",
    );
    expect((document.querySelector('[name="quantity"]') as HTMLInputElement).value).toBe('3');
  });

  it('multiplie la quantite par la valeur unitaire sans passer par un flottant', async () => {
    wrap(<AddObjectCard onDone={() => {}} presetCategory="metaux" />);
    // 3 x 0.1 is 0.30000000000000004 through doubles, and that is what a double would
    // post as the opening balance of a collection.
    fill({ name: 'Pieces', quantity: '3', unitValue: '0.1', purchasePrice: '0.29' });
    await submit();
    expect(bodyOf('/accounts/acc-new/balance')).toEqual({ balance: '0.3' });
    expect(patch.mock.calls[0]![1]).toMatchObject({ costBasis: '0.29' });
  });
});

describe('La normalisation de ce qui a ete tape', () => {
  it('accepte la virgule, le point manquant devant et la virgule finale', () => {
    expect(decimalInput('12,50')).toBe('12.50');
    expect(decimalInput('.5')).toBe('0.5');
    expect(decimalInput('12.')).toBe('12');
    expect(decimalInput('-1 234')).toBe('-1 234');
    expect(decimalInput('  42  ')).toBe('42');
  });

  it('rend absent un champ vide, et un zero seulement quand le zero veut dire vide', () => {
    expect(decimalInput('')).toBeUndefined();
    expect(decimalInput('   ')).toBeUndefined();
    expect(decimalInput('0')).toBe('0');
    expect(optionalDecimalInput('0')).toBeUndefined();
    expect(optionalDecimalInput('0.00')).toBeUndefined();
    expect(optionalDecimalInput('0.01')).toBe('0.01');
  });

  it('ne devine rien sur ce qui n est pas un nombre', () => {
    // The API refuses it and the card shows the refusal, which is what a typed word
    // deserves; guessing here would put back the silent alteration being removed.
    expect(decimalInput('beaucoup')).toBe('beaucoup');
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
describe('Ce qu un formulaire d ajout dit avant d avoir la liste des comptes', () => {
  it('ne renvoie pas creer une enveloppe qui existe peut-etre deja', () => {
    wrap(<AddEtfCard accounts={undefined} onDone={() => {}} />);

    expect(document.body.textContent).not.toContain(i18n.t('wealth:addEtf.noTarget'));
    expect(document.body.textContent).toContain(i18n.t('wealth:addLine.loadingAccounts'));
  });

  it('ne renvoie pas creer un portefeuille qui existe peut-etre deja', () => {
    wrap(<AddCryptoCard accounts={undefined} onDone={() => {}} />);

    expect(document.body.textContent).not.toContain(i18n.t('wealth:addCrypto.noTarget'));
  });

  it('le dit des que la reponse est la et ne porte aucune enveloppe', () => {
    wrap(<AddEtfCard accounts={[]} onDone={() => {}} />);

    expect(document.body.textContent).toContain(i18n.t('wealth:addEtf.noTarget'));
  });
});
