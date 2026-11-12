import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';
import { stubElementRect } from '../test/rect';

installLocalStorage();

const { get, patch } = await import('../test/doubles/api');

patch.mockResolvedValue(undefined);

const { Fees } = await import('./Fees');
const i18n = (await import('../i18n')).default;

stubElementRect(640, 224);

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
    annualPct: null,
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
describe('Fees: what the page claims', () => {
  it('replaces the percentage with a dash when there is nothing to divide', async () => {
    // A reader holding coins and a livret: fees paid, no invested line. A tile reading
    // "0,00 %" there is not an absence of answer, it is the claim that this portfolio
    // costs its owner nothing.
    get.mockResolvedValue(payload({ investedValue: 0, pctOfInvested: null }));
    renderPage();
    await settle();

    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText('0,00 %')).toBeNull();
    expect(screen.getByText(/rien à quoi rapporter ces frais/)).toBeTruthy();
  });

  it('says what the percentage is made of when it shows one', async () => {
    // One figure on a tile reads as a rate. This one is years of fees over one day's
    // value, and the two are not even over the same accounts.
    get.mockResolvedValue(payload());
    renderPage();
    await settle();

    expect(screen.getByText('0,60 %')).toBeTruthy();
    expect(screen.getByText(/Depuis l'origine, rapportés à votre valeur investie/)).toBeTruthy();
  });

  it('explains why the annual bars do not add up to the total', async () => {
    // The imported portfolio: most of what was paid is a cumulative amount typed on a
    // line, which carries no date and can be in no bar.
    get.mockResolvedValue(payload());
    renderPage();
    await settle();

    expect(screen.getByText(/ils n'apparaissent pas dans ce graphique/)).toBeTruthy();
  });

  it('says nothing of the sort when every euro paid carries a date', async () => {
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

    expect(screen.queryByText(/n'apparaissent pas dans ce graphique/)).toBeNull();
  });

  /**
   * jsdom lays nothing out, so the two lines this test names cannot be measured here:
   * the shape was measured in a real browser, at 320, 390, 430 and 768px, where the
   * title and its subtitle each broke into a column of two to four lines beside each
   * other. What jsdom can hold is the one rule that decided it: the row wraps, so the
   * subtitle drops under the title instead of sharing the line with it.
   */
  it("lets the funds card's subtitle run under its title", async () => {
    get.mockResolvedValue(payload());
    renderPage();
    await settle();

    const title = screen.getByText('Frais courants des fonds');
    // The heading sits in the span that also carries the mark, itself inside the row.
    const row = title.closest('h2')?.parentElement?.parentElement;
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
describe('platform fees: the three states', () => {
  it('says an unstated account has unknown fees, and never nil ones', async () => {
    get.mockResolvedValue(
      payload({
        platform: {
          accounts: [platformAccount(), platformAccount({ accountId: 'a2', name: 'Livret A' })],
          undeclared: 2,
          openAccounts: 2,
          annual: null,
        },
      }),
    );
    renderPage();
    await settle();

    // Each row says it in words, beside the account it is about.
    expect(screen.getAllByText('Non renseigné')).toHaveLength(2);
    // And the card says it once more as the state of the whole reading: not that the
    // accounts cost nothing, but that it does not know.
    expect(screen.getByText(/ils sont inconnus, pas nuls/)).toBeTruthy();
    // One empty field per account, and its placeholder is a dash: an amount, a unit or a
    // range written in grey there would be a rate this application suggested.
    const fields = screen.getAllByRole('textbox');
    const annual = screen.getAllByLabelText(/^Frais de plateforme par an/);
    expect(annual).toHaveLength(2);
    // B8: and each names its account, or a Tab through the list hears the same field twice.
    expect(new Set(annual.map((f) => f.getAttribute('aria-label'))).size).toBe(2);
    expect(fields.every((f) => (f as HTMLInputElement).placeholder === '—')).toBe(true);
    expect(annual.every((f) => (f as HTMLInputElement).value === '')).toBe(true);
    // Nothing anywhere on the page reads as a platform fee of zero.
    expect(screen.queryByText('Total déclaré :')).toBeNull();
  });

  it('adds a declared annual fee to the projection and says so', async () => {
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
        },
      }),
    );
    renderPage();
    await settle();

    expect(screen.getByText('6 480,00 €')).toBeTruthy();
    expect(
      screen.getByLabelText(/Les frais de plateforme que vous avez déclarés y sont ajoutés/),
    ).toBeTruthy();
    expect(screen.getByText(/Total déclaré : 24,00 € par an/)).toBeTruthy();
    // Everything is answered for, so the projection is not called a floor.
    expect(screen.queryByText(/est un minimum/)).toBeNull();
    expect(screen.queryByText('Non renseigné')).toBeNull();
  });

  it('calls the projection a floor while an account says nothing', async () => {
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
        },
      }),
    );
    renderPage();
    await settle();

    // Said twice, in the two places it changes what the reader should conclude: under the
    // projection it makes the tile a floor, and in the card it names what is missing.
    expect(
      screen.getByLabelText(/frais de plateforme renseignés : ce montant est un minimum/),
    ).toBeTruthy();
    expect(screen.getByText(/pas de frais renseignés : ces totaux sont des minimums/)).toBeTruthy();
  });

  it("shows a declared rate and what it comes to on the account's value", async () => {
    get.mockResolvedValue(
      payload({
        projected: { years: 20, amount: 9000, ter: 0.3, terAmount: 6000, platformAmount: 3000 },
        platform: {
          accounts: [platformAccount({ name: 'Assurance-vie', annual: 150, annualPct: 0.6 })],
          undeclared: 0,
          openAccounts: 1,
          annual: 150,
        },
      }),
    );
    renderPage();
    await settle();

    expect((screen.getByLabelText(/^Frais de plateforme par an/) as HTMLInputElement).value).toBe(
      '0,6',
    );
    expect(
      screen.getByRole('button', { name: /, Unité des frais par an\u202f: / }).textContent,
    ).toContain('%');
    expect(screen.getByText('150,00 € par an')).toBeTruthy();
    expect(screen.getByText(/Total déclaré : 150,00 € par an/)).toBeTruthy();
  });

  it('lists open accounts first, closed ones apart, and tells nil from unknown', async () => {
    get.mockResolvedValue(
      payload({
        platform: {
          accounts: [
            platformAccount({ accountId: 'a0', name: 'Ancien CTO', archived: true, annual: 24 }),
            platformAccount({ name: 'PEA', annual: 0 }),
            platformAccount({ accountId: 'a2', name: 'Livret A' }),
          ],
          undeclared: 1,
          openAccounts: 2,
          annual: 0,
        },
      }),
    );
    renderPage();
    await settle();

    const open = screen.getByRole('list', { name: 'Frais de la plateforme' });
    const closed = screen.getByRole('list', { name: 'Comptes clôturés' });
    expect(within(open).queryByText('Ancien CTO')).toBeNull();
    expect(within(closed).getByText('Ancien CTO')).toBeTruthy();
    expect(within(open).getByText('Sans frais').closest('li')?.textContent).toContain('PEA');
    expect(within(open).getByText('Non renseigné').closest('li')?.textContent).toContain(
      'Livret A',
    );
  });

  it('saves the figure in the unit the reader picks', async () => {
    get.mockResolvedValue(
      payload({
        platform: {
          accounts: [platformAccount()],
          undeclared: 1,
          openAccounts: 1,
          annual: null,
        },
      }),
    );
    renderPage();
    await settle();

    const field = screen.getByLabelText(/^Frais de plateforme par an/) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(field, { target: { value: '0,85' } });
      fireEvent.blur(field);
    });
    expect(patch).toHaveBeenLastCalledWith('/accounts/a1', { platformFeeAnnual: '0.85' });

    await act(async () => {
      screen.getByRole('button', { name: /, Unité des frais par an\u202f: / }).click();
    });
    await act(async () => {
      within(screen.getByRole('listbox')).getByRole('option', { name: '%' }).click();
    });
    expect(patch).toHaveBeenLastCalledWith('/accounts/a1', { platformFeeAnnualPct: '0.85' });
  });

  it('refuses a rate above a hundred', async () => {
    get.mockResolvedValue(
      payload({
        platform: {
          accounts: [platformAccount({ annual: 0, annualPct: 1 })],
          undeclared: 0,
          openAccounts: 1,
          annual: 0,
        },
      }),
    );
    renderPage();
    await settle();

    const field = screen.getByLabelText(/^Frais de plateforme par an/) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(field, { target: { value: '120' } });
      fireEvent.blur(field);
    });
    expect(patch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('entre 0 et 100');
  });

  it("sends the stated amount to the account's route, and an empty field takes it back", async () => {
    get.mockResolvedValue(
      payload({
        platform: {
          accounts: [platformAccount({ annual: 24 })],
          undeclared: 0,
          openAccounts: 1,
          annual: 24,
        },
      }),
    );
    renderPage();
    await settle();

    const field = screen.getByLabelText(/^Frais de plateforme par an/) as HTMLInputElement;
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

  it('refuses a malformed amount and says so out loud', async () => {
    get.mockResolvedValue(
      payload({
        platform: {
          accounts: [platformAccount()],
          undeclared: 1,
          openAccounts: 1,
          annual: null,
        },
      }),
    );
    renderPage();
    await settle();

    const field = screen.getByLabelText(/^Frais de plateforme par an/) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(field, { target: { value: '-3' } });
      fireEvent.blur(field);
    });

    expect(patch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('un nombre positif');
  });

  it('lets the reader declare a fee while nothing else is measurable', async () => {
    // One checking account, no line, no operation, nothing paid: the page has nothing to
    // report and the reader still has a fee to state, so the empty state cannot take the
    // whole screen and the one field they need with it.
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
        },
      }),
    );
    renderPage();
    await settle();

    expect(screen.getByText(/Aucun frais à mesurer pour l'instant/)).toBeTruthy();
    expect(screen.getByLabelText(/^Frais de plateforme par an/)).toBeTruthy();
  });
});
