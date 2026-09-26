import { beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { act, render, screen } from '@testing-library/react';

vi.mock('../lib/api', () => import('../test/doubles/api'));
const { get } = await import('../test/doubles/api');
vi.mock('../auth/AuthProvider', () => import('../test/doubles/auth'));
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { isDemo: false } }));
const { RealEstate } = await import('./RealEstate');
const { formatEur } = await import('../lib/format');
const i18n = (await import('../i18n')).default;

/**
 * What the real-estate page shows of the debt, and where the figure comes from.
 *
 * The three tiles render `totals` as the API computes it and recompute nothing. Computed
 * over the loans of the listed walls alone, they miss the loan of a share of paper real
 * estate and every loan with no schedule. A total recomputed in the browser is a third
 * answer to a question that has one, which is what is checked here: the figures in the DOM
 * are the payload's. The proof about the gestures that made them diverge is on the API
 * side, in `real-estate/who-answers-the-debt.test.ts`.
 */

/** A reader's whole real estate, as GET /real-estate answers it. */
const RESPONSE = {
  properties: [
    {
      accountId: 'home',
      name: 'Residence principale',
      institution: null,
      openedAt: null,
      kind: 'residence_principale',
      areaSqm: null,
      address: null,
      builtYear: null,
      details: null,
      archived: false,
      value: 300000,
      balanceAsOf: '2026-01-01',
      equity: 120000,
      ltv: 60,
      loan: {
        accountId: 'mortgage',
        name: 'Pret residence',
        archived: false,
        remainingBalance: 180000,
        balanceAsOf: '2026-01-01',
        originalPrincipal: 240000,
        ratePct: 3,
        termMonths: 300,
        startDate: '2021-01-01',
        schedule: null,
      },
    },
    {
      accountId: 'scpi',
      name: 'SCPI',
      institution: null,
      openedAt: null,
      kind: 'scpi',
      areaSqm: null,
      address: null,
      builtYear: null,
      details: null,
      archived: false,
      value: 50000,
      balanceAsOf: '2026-01-01',
      equity: 14000,
      ltv: 72,
      loan: {
        accountId: 'scpi-loan',
        name: 'Pret SCPI',
        archived: false,
        remainingBalance: 36000,
        balanceAsOf: '2026-01-01',
        originalPrincipal: 40000,
        ratePct: 2.5,
        termMonths: 180,
        startDate: '2024-01-01',
        schedule: null,
      },
    },
  ],
  loans: [
    {
      accountId: 'mortgage',
      name: 'Pret residence',
      archived: false,
      remainingBalance: 180000,
      balanceAsOf: '2026-01-01',
      originalPrincipal: 240000,
      ratePct: 3,
      termMonths: 300,
      startDate: '2021-01-01',
      schedule: null,
    },
    {
      accountId: 'scpi-loan',
      name: 'Pret SCPI',
      archived: false,
      remainingBalance: 36000,
      balanceAsOf: '2026-01-01',
      originalPrincipal: 40000,
      ratePct: 2.5,
      termMonths: 180,
      startDate: '2024-01-01',
      schedule: null,
    },
    {
      accountId: 'works',
      name: 'Pret travaux',
      archived: true,
      remainingBalance: 18000,
      balanceAsOf: '2026-01-01',
      originalPrincipal: 20000,
      ratePct: 4,
      termMonths: null,
      startDate: '2025-06-01',
      schedule: null,
    },
  ],
  totals: { propertyValue: 300000, debt: 234000, equity: 66000 },
};

beforeAll(async () => {
  // One language per first screen: the two namespaces this page reads, loaded before the
  // render, or the labels arrive a pass later than the figures.
  await i18n.changeLanguage('fr');
  await i18n.loadNamespaces(['realEstate', 'wealth']);
});

/** Every kind of space folded to the ordinary one, which testing-library already does. */
const plain = (s: string) => s.replace(/\s/g, ' ');

async function renderPage() {
  get.mockImplementation((path: string) => Promise.resolve(path === '/accounts' ? [] : RESPONSE));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <MemoryRouter initialEntries={['/immobilier']}>
      <QueryClientProvider client={client}>
        <RealEstate />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  /* react-query notifies through `setTimeout(cb, 0)`, so the render carrying the answer is
     a macrotask behind the promise: two ticks and not a wait. Two, because this page makes
     two requests and the first tick only delivers one. */
  for (let i = 0; i < 2; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  return view;
}

describe('the tiles of the real-estate page', () => {
  it('render the totals of the payload, recomputing none of them', async () => {
    const { container } = await renderPage();

    /* The label, then the figure beside it: raw `textContent` rather than a query by role,
       with the spaces folded -- `formatEur` separates thousands with a narrow no-break space,
       which nothing would see in a diff. */
    const tile = (label: string) => {
      const head = [...container.querySelectorAll('p')].find((el) => el.textContent === label);
      return plain(head?.nextElementSibling?.textContent ?? '');
    };
    // `formatEur` and not a literal: what is checked is the FIGURE, and a copied string would
    // fail this test on the narrow no-break space of the separator.
    expect(tile('Valeur des biens')).toBe(plain(formatEur(300000)));
    // The three loans added up, the paper-real-estate one and the archived one included.
    expect(tile('Capital restant dû')).toBe(plain(formatEur(234000)));
    expect(tile('Valeur nette')).toBe(plain(formatEur(66000)));
  });

  /* A loan funding paper real estate escapes everything: the tile rules it out as paper,
     and no card is drawn either, because the property *is* in `properties` and *carries*
     that loan. So "a loan with no card" has to be asked of the properties this page DRAWS,
     and not of every one it receives. */
  it('draw a card for every loan no property card carries', async () => {
    await renderPage();

    // The walls, with their loan inside.
    expect(screen.getByText('Residence principale')).toBeTruthy();
    // And the two loans with no property card, each under its own name.
    expect(screen.getByText('Pret SCPI')).toBeTruthy();
    expect(screen.getByText('Pret travaux')).toBeTruthy();
    // The archived loan is listed and marked, never erased: net worth still subtracts it, and
    // archiving is a shelf and not a repayment.
    expect(screen.getAllByText('Archivé')).toHaveLength(1);
    // Paper real estate stays a category of the wealth screen: no property card for it here.
    expect(screen.queryByRole('heading', { name: 'SCPI' })).toBeNull();
  });

  /* A loan with no schedule does have an outstanding balance: what it has no repartition.
     Drawing none of it leaves the debt on no screen at all. */
  it('show the debt of a loan with no schedule', async () => {
    await renderPage();

    expect(screen.getByText(plain(formatEur(180000)))).toBeTruthy();
    expect(screen.getByText(plain(formatEur(18000)))).toBeTruthy();
    // And say why the rest of the card is absent.
    expect(screen.getAllByText(/Aucun échéancier/).length).toBeGreaterThan(0);
  });
});
