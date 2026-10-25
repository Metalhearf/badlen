import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { PEA_PME_CONTRIBUTION_CAP_EUR } from '@badlen/shared';
import { formatEur } from '../../lib/format';

const { get, patch } = await import('../../test/doubles/api');

const { AccountSettingsTab } = await import('./AccountSettingsTab');
const i18n = (await import('../../i18n')).default;

/**
 * What is left of the 150 000 EUR a PEA may be paid, as the account's Réglages tab draws
 * it, and the contresens this card exists not to commit.
 *
 * The ceiling is on the versements. The value of the plan is not one and the sum of the
 * buy orders is not one either, so what is held here is, in order: that the card says it
 * does not know until a reader states a figure, that the figure it draws is theirs and
 * never the account's value, that the estimate is offered as a proposal with its working
 * shown, and that a type with no ceiling gets no card at all.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  get.mockReset();
  patch.mockReset();
  patch.mockResolvedValue({});
  get.mockImplementation((path: string) => {
    if (path === '/positions') return Promise.resolve({ positions: [] });
    if (path.endsWith('/contributions/estimate')) {
      return Promise.resolve({
        amountEur: '37450.00',
        orders: 24,
        otherCurrencyOrders: 0,
        from: '2023-08-11',
        to: '2026-05-02',
      });
    }
    return Promise.resolve([]);
  });
});

function account(over: Record<string, unknown>) {
  return {
    id: 'acc-1',
    name: 'PEA Parquet Direct',
    type: 'pea',
    institution: 'Parquet Direct',
    currency: 'EUR',
    iban: null,
    bic: null,
    assetClass: 'equities' as const,
    valueEur: '300000.00',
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
    balanceAsOf: null,
    cashEur: '0.00',
    contributionsEur: null,
    contributionsStatedAt: null,
    unpricedHoldings: 0,
    pricedHoldings: 1,
    foreignCurrency: [],
    ...over,
  };
}

function renderTab(over: Record<string, unknown>) {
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

function text(container: HTMLElement) {
  return container.textContent?.replace(/\s+/g, ' ') ?? '';
}

/**
 * The amount field, by its id rather than by its label: an accessible-name lookup walks
 * the whole tree and this tab draws five cards, and the label carries a French
 * apostrophe a test would have to spell exactly. The `for`/`id` pair is asserted once,
 * below, which is what the label query would have been proving.
 */
function amountField() {
  return document.querySelector('#account-contributions-amount') as HTMLInputElement;
}

/**
 * The save button of this card and not the one above it: the Réglages tab draws an
 * opening date with a form of its own, and both say Enregistrer. Scoped through the
 * field, so it stays the right button whatever else the tab grows.
 */
function saveContributions() {
  const form = amountField().closest('form') as HTMLFormElement;
  return within(form).getByText('Enregistrer');
}

describe("the PEA's payment ceiling", () => {
  it('says it does not know while nothing has been stated', async () => {
    const { container } = renderTab({});
    await settle();

    const said = text(container);
    expect(said).toContain('Plafond de versements');
    expect(said).toContain('ne sait pas combien vous avez versé');
    expect(said).toContain('Renseigner mes versements');
    // No remainder is announced, there being nothing to subtract from the ceiling.
    expect(said).not.toContain('Il vous reste');
  });

  it('reads the stated amount and what is left of the ceiling', async () => {
    const { container } = renderTab({
      contributionsEur: '42000.00',
      contributionsStatedAt: '2026-08-14',
    });
    await settle();

    const said = text(container);
    expect(said).toContain('42 000,00 € versés');
    expect(said).toContain('Il vous reste 108 000,00 €');
    expect(said).toContain('Plafond 150 000 €');
    expect(said).toContain('Mettre à jour');
  });

  it('never takes the value of the account for what was paid into it', async () => {
    // The trap of this whole card. This PEA is worth 300 000 EUR and has been paid
    // 40 000: it has overrun nothing, and the 300 000 must appear nowhere near the
    // ceiling. Gains and reinvested dividends consume no part of it.
    const { container } = renderTab({
      valueEur: '300000.00',
      contributionsEur: '40000.00',
      contributionsStatedAt: '2026-08-14',
    });
    await settle();

    const said = text(container);
    expect(said).toContain('40 000,00 € versés');
    expect(said).toContain('Il vous reste 110 000,00 €');
    expect(said).not.toContain('dépassent le plafond');
  });

  it('announces an overrun calmly, as information', async () => {
    const { container } = renderTab({
      contributionsEur: '153200.00',
      contributionsStatedAt: '2026-08-14',
    });
    await settle();

    const said = text(container);
    expect(said).toContain('dépassent le plafond de 3 200,00 €');
    expect(said).not.toContain('Il vous reste');
    // Said and not sounded: nothing in this sentence carries the error ink, and nothing
    // announces itself as an alert. An overpaid plan is sorted out with the bank. On the
    // card and not on the page: the tab ends on the account's own gestures, whose delete
    // button carries the danger ink and is right to.
    const card = screen
      .getByRole('heading', { name: i18n.t('wealth:accounts.cap.title') })
      .closest('.rounded-card')!;
    expect(card.querySelector('[role="alert"]')).toBe(null);
    expect(card.querySelector('.text-negative')).toBe(null);
  });

  it('explains that the ceiling is on the payments and not on the value', async () => {
    renderTab({ contributionsEur: '42000.00' });
    await settle();

    // What the ceiling counts is behind the mark on the card's heading.
    const said = (
      screen.getByLabelText(/porte sur vos versements/).getAttribute('aria-label') ?? ''
    ).replace(/\s+/g, ' ');
    expect(said).toContain('celui que vous déclarez');
    // And the neighbouring ceiling the product does not apply is named, since an account
    // filed here under the same type would read the wrong figure without this sentence.
    // The figure is interpolated from the shared constant rather than copied, and a
    // mistyped variable would leave the placeholder on screen where a test looking only
    // for the name would not notice.
    expect(said).toContain('PEA-PME');
    expect(said).toContain(
      formatEur(PEA_PME_CONTRIBUTION_CAP_EUR, { decimals: 0 }).replace(/\s+/g, ' '),
    );
  });

  it('offers the sum of the orders while saying that it is an estimate', async () => {
    const { container } = renderTab({});
    await settle();

    fireEvent.click(screen.getByText('Renseigner mes versements'));
    await settle();

    const said = text(container);
    expect(said).toContain('24 ordres');
    expect(said).toContain('37 450,00 €');
    const why = screen.getByLabelText(/Ce n'est pas votre total versé/).getAttribute('aria-label')!;
    expect(why).toContain('ne consomme pas le plafond');
    // The field stays empty while the reader has not asked for that starting point: an
    // offered figure is not a computed one.
    expect(amountField().value).toBe('');
  });

  it('gives the field a label that names it', async () => {
    // What the queries above buy their way out of, proved once here: the field the tests
    // reach by id is the one the label names, so a reader on a screen reader is asked for
    // the same thing the tests type into.
    renderTab({});
    await settle();
    fireEvent.click(screen.getByText('Renseigner mes versements'));
    await settle();

    const label = document.querySelector('label[for="account-contributions-amount"]');
    expect(label?.textContent).toContain('Total versé');
  });

  it('fills the field with the estimate only when it is asked for', async () => {
    renderTab({});
    await settle();
    fireEvent.click(screen.getByText('Renseigner mes versements'));
    await settle();

    fireEvent.click(screen.getByText('Partir de 37 450,00 €'));
    expect(amountField().value).toBe('37450.00');
  });

  it("writes the stated amount to the account's own route", async () => {
    renderTab({});
    await settle();
    fireEvent.click(screen.getByText('Renseigner mes versements'));
    await settle();

    fireEvent.change(amountField(), { target: { value: '42000,50' } });
    fireEvent.click(saveContributions());
    await settle();

    // A French keyboard comma arrives as a point, and the amount travels as text: nothing
    // here goes through a float.
    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { contributions: '42000.50' });
    // The box empties on success, so the sentence is where the figure is read back.
    expect(screen.getByRole('status').textContent).toBe(
      `Total versé enregistré\u202f: ${formatEur('42000.50')}.`,
    );
  });

  it('accepts a grouped amount the way the reader reads it', async () => {
    // Found by typing into the real screen: the estimate right above the field reads
    // "43 104,00 €", so a reader states their own total the same way. Six figures get
    // grouped, and refusing the grouping refuses the way the amount is written.
    renderTab({});
    await settle();
    fireEvent.click(screen.getByText('Renseigner mes versements'));
    await settle();

    fireEvent.change(amountField(), { target: { value: '41 200,00' } });
    fireEvent.click(saveContributions());
    await settle();

    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { contributions: '41200.00' });
  });

  it('clears the amount to go back to not knowing', async () => {
    renderTab({ contributionsEur: '42000.00', contributionsStatedAt: '2026-08-14' });
    await settle();
    fireEvent.click(screen.getByText('Mettre à jour'));
    await settle();

    fireEvent.click(screen.getByText('Effacer'));
    await settle();

    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { contributions: '' });
  });

  it('asks for the estimate only once the form is open', async () => {
    renderTab({});
    await settle();
    expect(get.mock.calls.flat()).not.toContain('/accounts/acc-1/contributions/estimate');

    fireEvent.click(screen.getByText('Renseigner mes versements'));
    await settle();
    expect(get.mock.calls.flat()).toContain('/accounts/acc-1/contributions/estimate');
  });

  it('has nothing to offer when the account carries no order', async () => {
    get.mockImplementation((path: string) => {
      if (path === '/positions') return Promise.resolve({ positions: [] });
      if (path.endsWith('/contributions/estimate')) {
        return Promise.resolve({
          amountEur: '0.00',
          orders: 0,
          otherCurrencyOrders: 0,
          from: null,
          to: null,
        });
      }
      return Promise.resolve([]);
    });
    const { container } = renderTab({});
    await settle();
    fireEvent.click(screen.getByText('Renseigner mes versements'));
    await settle();

    expect(text(container)).toContain("Aucun ordre d'achat sur ce compte");
  });
});

describe('the accounts with no payment ceiling', () => {
  it('draws no ceiling on a life-insurance contract, which has none', async () => {
    // An assurance-vie takes what it is paid. A ceiling drawn on one would be a legal
    // statement about the wrong product, on the screen a reader acts from.
    const { container } = renderTab({ type: 'av', name: 'Sérénix Horizon 2', cashEur: null });
    await settle();

    expect(text(container)).not.toContain('Plafond de versements');
  });

  it('draws nothing on a passbook either', async () => {
    const { container } = renderTab({ type: 'savings', name: 'Livret A', cashEur: null });
    await settle();

    expect(text(container)).not.toContain('Plafond de versements');
  });
});
