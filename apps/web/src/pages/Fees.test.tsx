import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();
const patch = vi.fn();

vi.mock('../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: vi.fn(),
    patch: (path: string, body: unknown) => patch(path, body),
    del: vi.fn(),
  },
}));

patch.mockResolvedValue(undefined);

const { Fees } = await import('./Fees');
const i18n = (await import('../i18n')).default;

/** recharts measures a box jsdom never lays out; without these it draws nothing. */
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as never;
Element.prototype.getBoundingClientRect = () =>
  ({ width: 640, height: 224, top: 0, left: 0, right: 640, bottom: 224, x: 0, y: 0 }) as DOMRect;

/** The whole answer of GET /fees, with the parts a case does not care about emptied. */
function payload(over: Record<string, unknown> = {}) {
  return {
    totalPaid: 600,
    holdingsFees: 570,
    transactionFees: 30,
    investedValue: 100000,
    pctOfInvested: 0.6,
    avgTer: 0.3,
    projected: { years: 20, amount: 6000, ter: 0.3, terAmount: 6000, platformAmount: 0 },
    byAccount: [{ accountId: 'a', name: 'PEA', category: 'investissement', fees: 570 }],
    byYear: [{ year: 2025, fees: 30 }],
    funds: [],
    // No account by default, so the platform card is not drawn at all and every case
    // written before it existed keeps saying only what it said.
    platform: {
      accounts: [],
      undeclared: 0,
      openAccounts: 0,
      annual: null,
      perOperationToDate: null,
      operations: 0,
    },
    ...over,
  };
}

/** One row of the platform card: an account the reader has declared nothing for. */
function platformAccount(over: Record<string, unknown> = {}) {
  return {
    accountId: 'a1',
    name: 'PEA Bourse',
    category: 'investissement',
    archived: false,
    annual: null,
    perOperation: null,
    operations: 0,
    perOperationToDate: null,
    ...over,
  };
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Fees />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** react-query hands its answer over a macrotask later; ticks rather than a poll. */
async function settle(ticks = 4) {
  for (let i = 0; i < ticks; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * What the cost-of-ownership page claims, and the two claims it must never make with
 * nothing to back them: a percentage printed where there is nothing to divide by, and a
 * chart whose bars add up to a fraction of the total above them with nothing on the page
 * saying why.
 */
describe('Frais : ce que la page affirme', () => {
  it('remplace le pourcentage par un tiret quand il n y a rien a diviser', async () => {
    // A reader holding coins and a livret: fees paid, no invested line. A tile reading
    // "0,00 %" there is not an absence of answer, it is the claim that this portfolio
    // costs its owner nothing.
    get.mockResolvedValue(payload({ investedValue: 0, pctOfInvested: null }));
    renderPage();
    await settle();

    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText('0,00 %')).toBeNull();
    expect(screen.getByText(/il n'y a pas de base à rapporter/)).toBeTruthy();
  });

  it('dit de quoi le pourcentage est fait quand il en affiche un', async () => {
    // One figure on a tile reads as a rate. This one is years of fees over one day's
    // value, and the two are not even over the same accounts.
    get.mockResolvedValue(payload());
    renderPage();
    await settle();

    expect(screen.getByText('0,60 %')).toBeTruthy();
    expect(screen.getByText(/Depuis l'origine, sur votre valeur investie/)).toBeTruthy();
  });

  it('explique pourquoi les barres annuelles ne font pas le total', async () => {
    // The imported portfolio: most of what was paid is a cumulative amount typed on a
    // line, which carries no date and can be in no bar.
    get.mockResolvedValue(payload());
    renderPage();
    await settle();

    expect(screen.getByText(/dans aucune barre/)).toBeTruthy();
  });

  it('ne dit rien de tel quand chaque euro paye porte une date', async () => {
    // Nothing to explain: the bars add up to the tile, so a sentence about undated fees
    // would send the reader looking for a difference that is not there.
    get.mockResolvedValue(
      payload({
        totalPaid: 30,
        holdingsFees: 0,
        byAccount: [],
        byYear: [{ year: 2025, fees: 30 }],
      }),
    );
    renderPage();
    await settle();

    expect(screen.queryByText(/dans aucune barre/)).toBeNull();
  });

  /**
   * jsdom lays nothing out, so the two lines this test names cannot be measured here:
   * the shape was measured in a real browser, at 320, 390, 430 and 768px, where the
   * title and its subtitle each broke into a column of two to four lines beside each
   * other. What jsdom can hold is the one rule that decided it: the row wraps, so the
   * subtitle drops under the title instead of sharing the line with it.
   */
  it('laisse le sous-titre de la carte des fonds passer sous le titre', async () => {
    get.mockResolvedValue(payload());
    renderPage();
    await settle();

    const title = screen.getByText('Frais courants des fonds');
    const row = title.parentElement;
    expect(row?.className).toContain('flex-wrap');
    expect(row?.textContent).toContain('Le pourcentage annuel prélevé par chaque fonds');
  });
});

/**
 * The fees the reader declares their platform takes, in the three states they can be in.
 *
 * The first is what this card was built for. Custody fees and account-keeping charges are
 * on a statement and on no operation, no rate card is shipped, and an account nobody has
 * answered for therefore has unknown fees. Every assertion below about that state is an
 * assertion that the page says so rather than printing a zero.
 */
describe('Frais de la plateforme : les trois etats', () => {
  it('dit qu un compte non renseigne a des frais inconnus, jamais nuls', async () => {
    get.mockResolvedValue(
      payload({
        platform: {
          accounts: [platformAccount(), platformAccount({ accountId: 'a2', name: 'Livret A' })],
          undeclared: 2,
          openAccounts: 2,
          annual: null,
          perOperationToDate: null,
          operations: 0,
        },
      }),
    );
    renderPage();
    await settle();

    // Each row says it in words, beside the account it is about.
    expect(screen.getAllByText('Non renseigné')).toHaveLength(2);
    // And the card says it once more as the state of the whole reading: not that the
    // accounts cost nothing, but that it does not know.
    expect(screen.getByText(/elle dit qu'elle ne le sait pas/)).toBeTruthy();
    // Two empty fields per account, and their placeholder is a dash: an amount, a unit or
    // a range written in grey there would be a rate this application suggested.
    const fields = screen.getAllByRole('textbox');
    const annual = screen.getAllByLabelText('Frais de plateforme par an');
    expect(annual).toHaveLength(2);
    expect(fields.every((f) => (f as HTMLInputElement).placeholder === '—')).toBe(true);
    expect(annual.every((f) => (f as HTMLInputElement).value === '')).toBe(true);
    // Nothing anywhere on the page reads as a platform fee of zero.
    expect(screen.queryByText('Total déclaré :')).toBeNull();
  });

  it('ajoute un frais annuel declare a la projection et le dit', async () => {
    get.mockResolvedValue(
      payload({
        // The funds' own 6 000 plus 24 EUR a year over the twenty years the projection
        // runs, which the API added up before sending it.
        projected: { years: 20, amount: 6480, ter: 0.3, terAmount: 6000, platformAmount: 480 },
        platform: {
          accounts: [platformAccount({ annual: 24 })],
          undeclared: 0,
          openAccounts: 1,
          annual: 24,
          perOperationToDate: null,
          operations: 0,
        },
      }),
    );
    renderPage();
    await settle();

    expect(screen.getByText('6 480,00 €')).toBeTruthy();
    expect(
      screen.getByText(/Les frais de plateforme que vous avez déclarés y sont ajoutés/),
    ).toBeTruthy();
    expect(screen.getByText(/Total déclaré : 24,00 € par an/)).toBeTruthy();
    // Everything is answered for, so the projection is not called a floor.
    expect(screen.queryByText(/est un plancher/)).toBeNull();
    expect(screen.queryByText('Non renseigné')).toBeNull();
  });

  it('appelle la projection un plancher tant qu un compte ne dit rien', async () => {
    get.mockResolvedValue(
      payload({
        projected: { years: 20, amount: 6480, ter: 0.3, terAmount: 6000, platformAmount: 480 },
        platform: {
          accounts: [
            platformAccount({ annual: 24 }),
            platformAccount({ accountId: 'a2', name: 'CTO' }),
          ],
          undeclared: 1,
          openAccounts: 2,
          annual: 24,
          perOperationToDate: null,
          operations: 0,
        },
      }),
    );
    renderPage();
    await settle();

    // Said twice, in the two places it changes what the reader should conclude: under the
    // projection it makes the tile a floor, and in the card it names what is missing.
    expect(screen.getByText(/ce montant est un plancher/)).toBeTruthy();
    expect(screen.getByText(/ses frais sont inconnus et non nuls/)).toBeTruthy();
  });

  it('compte un frais par operation sans le projeter ni le compter comme paye', async () => {
    get.mockResolvedValue(
      payload({
        platform: {
          accounts: [
            platformAccount({ perOperation: 1.5, operations: 15, perOperationToDate: 22.5 }),
          ],
          undeclared: 0,
          openAccounts: 1,
          annual: null,
          perOperationToDate: 22.5,
          operations: 15,
        },
      }),
    );
    renderPage();
    await settle();

    expect(screen.getByText('22,50 €')).toBeTruthy();
    expect(screen.getByText(/Vos 15 opérations enregistrées/)).toBeTruthy();
    // The two places it is deliberately absent from, said on the page rather than only in
    // the API's comment: the paid total and the projection.
    expect(screen.getByText(/n'entre pas dans « Frais payés »/)).toBeTruthy();
    expect(screen.getByText(/il n'entre pas dans la projection/)).toBeTruthy();
    // No annual amount is declared, so the projection is the funds' own and says nothing
    // about a platform.
    expect(screen.getByText('6 000,00 €')).toBeTruthy();
    expect(screen.queryByText(/Les frais de plateforme que vous avez déclarés/)).toBeNull();
  });

  it('envoie le montant saisi sur la route du compte, et le vide le reprend', async () => {
    get.mockResolvedValue(
      payload({
        platform: {
          accounts: [platformAccount({ annual: 24 })],
          undeclared: 0,
          openAccounts: 1,
          annual: 24,
          perOperationToDate: null,
          operations: 0,
        },
      }),
    );
    renderPage();
    await settle();

    const field = screen.getByLabelText('Frais de plateforme par an') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(field, { target: { value: '36,50' } });
      fireEvent.blur(field);
    });
    // The comma a French reader types, and the point the column takes.
    expect(patch).toHaveBeenCalledWith('/accounts/a1', { platformFeeAnnual: '36.50' });

    // Emptied, it clears the column: a figure that cannot be taken back makes the first
    // typo permanent, and a cleared column puts the row back to saying it was not told.
    await act(async () => {
      fireEvent.change(field, { target: { value: '' } });
      fireEvent.blur(field);
    });
    expect(patch).toHaveBeenLastCalledWith('/accounts/a1', { platformFeeAnnual: '' });
  });

  it('refuse un montant hors forme et le dit a haute voix', async () => {
    get.mockResolvedValue(
      payload({
        platform: {
          accounts: [platformAccount()],
          undeclared: 1,
          openAccounts: 1,
          annual: null,
          perOperationToDate: null,
          operations: 0,
        },
      }),
    );
    renderPage();
    await settle();

    const field = screen.getByLabelText('Frais de plateforme par an') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(field, { target: { value: '-3' } });
      fireEvent.blur(field);
    });

    expect(patch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('un nombre positif');
  });

  it('laisse le lecteur declarer un frais alors que rien d autre n est mesurable', async () => {
    // One checking account, no line, no operation, nothing paid: the page has nothing to
    // report and the reader still has a fee to state. The empty state used to take the
    // whole screen and the one field they needed with it.
    get.mockResolvedValue(
      payload({
        totalPaid: 0,
        holdingsFees: 0,
        transactionFees: 0,
        investedValue: 0,
        pctOfInvested: null,
        avgTer: null,
        byAccount: [],
        byYear: [],
        funds: [],
        platform: {
          accounts: [platformAccount({ name: 'Compte courant', category: 'courant' })],
          undeclared: 1,
          openAccounts: 1,
          annual: null,
          perOperationToDate: null,
          operations: 0,
        },
      }),
    );
    renderPage();
    await settle();

    expect(screen.getByText(/Aucun frais à mesurer pour l'instant/)).toBeTruthy();
    expect(screen.getByLabelText('Frais de plateforme par an')).toBeTruthy();
  });
});
