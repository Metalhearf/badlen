import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const get = vi.fn();

vi.mock('../../lib/api', () => ({
  api: { get: (path: string) => get(path), post: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

const { AccountContents } = await import('./AccountContents');
const i18n = (await import('../../i18n')).default;

/**
 * The cash an envelope holds beside its lines, as the account's first tab draws it: a
 * row of the same table as the lines, with the same pencil onto the form that states a
 * new figure for it.
 *
 * The distinction being checked is the one a single `ManualBalance` column would hide:
 * the same row is the whole account on a passbook, the cash beside the securities on a
 * PEA, and neither on an assurance-vie, whose euro fund is a support and not a waiting
 * room. Three types, three sentences, one column.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
});

/**
 * The two routes this tab reads: the lines of the whole reader, filtered to this account,
 * and the dated balances of the account. Both answer empty here, because what is under
 * test is what the tab says about the cash and not what it says about a security.
 */
get.mockImplementation((path: string) =>
  Promise.resolve(path === '/positions' ? { positions: [] } : []),
);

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
    valueEur: '8058.35',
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
    balanceAsOf: '2026-08-03',
    cashEur: '58.35',
    unpricedHoldings: 0,
    pricedHoldings: 1,
    foreignCurrency: [],
    ...over,
  };
}

function renderTab(over: Record<string, unknown>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // A router around it: the foot of the lines table is the link that adds one, and a
  // `Link` outside a router throws before anything is drawn.
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccountContents account={account(over) as never} />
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

describe("les especes d'une enveloppe", () => {
  it('nomme la poche et son montant comme une rangee du tableau des lignes', async () => {
    const { container } = renderTab({});
    await settle();

    const said = text(container);
    expect(said).toContain('Espèces');
    expect(said).toContain('58,35');
    // Et jamais la phrase du livret, qui dit que ce montant est le compte.
    expect(said).not.toContain('Solde de ce compte');

    // La rangée porte le crayon des autres, nommé comme elles: c'est par là qu'un solde
    // se saisit maintenant, et non par une carte sous le tableau.
    expect(screen.getByLabelText('Corriger la ligne Espèces')).toBeTruthy();
    // Le formulaire n'est pas sur la page tant que personne ne l'a demandé.
    expect(said).not.toContain('Saisir un solde espèces');
  });

  it('ouvre le formulaire de saisie depuis le crayon de cette rangee', async () => {
    renderTab({});
    await settle();

    await act(async () => {
      fireEvent.click(screen.getByLabelText('Corriger la ligne Espèces'));
    });
    await settle();

    const dialog = screen.getByRole('dialog');
    expect(text(dialog)).toContain('Saisir un solde espèces');
  });

  it('annonce la poche vide en une phrase, sans montant a lire', async () => {
    renderTab({ balanceAsOf: null, cashEur: '0.00', valueEur: '8000.00' });
    await settle();

    await act(async () => {
      fireEvent.click(screen.getByLabelText('Corriger la ligne Espèces'));
    });
    await settle();

    const said = text(screen.getByRole('dialog'));
    expect(said).toContain('compte espèces, et il est vide');
    expect(said).toContain('Saisir un solde espèces');
  });

  it("laisse une assurance-vie parler de solde saisi, jamais d'especes", async () => {
    const { container } = renderTab({ type: 'av', name: 'Sérénix Horizon 2', cashEur: null });
    await settle();

    const said = text(container);
    expect(said).toContain('un solde saisi à la main');
    expect(said).not.toContain('Espèces');
  });

  it("garde au livret le solde qui est son compte, et ne lui invente pas d'especes", async () => {
    const { container } = renderTab({ type: 'savings', name: 'Livret A', cashEur: null });
    await settle();

    const said = text(container);
    expect(said).toContain('Solde de ce compte');
    expect(said).toContain('Aucune source ne rafraîchit ce montant');
    expect(said).not.toContain('Espèces');
  });
});
