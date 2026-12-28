import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { stubElementRect } from '../../test/rect';

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;
stubElementRect(320, 200);

const { get } = await import('../../test/doubles/api');
const { LoanDetails } = await import('./LoanDetails');
const { BalanceHistory } = await import('../BalanceHistory');
const i18n = (await import('../../i18n')).default;

/**
 * A loan opens on its terms the way /immobilier shows them, links to its property, and
 * shows its stated balances with the sign of the total above them.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
});

const points = Array.from({ length: 4 }, (_, i) => ({
  date: `${2023 + i}-01-01`,
  balance: 200_000 - i * 20_000,
  principalCum: i * 20_000,
  interestCum: i * 4_000,
}));

const loan = {
  accountId: 'acc-loan',
  name: 'Prêt immobilier',
  archived: false,
  remainingBalance: 123_323.87,
  balanceAsOf: '2026-12-28',
  originalPrincipal: 200_000,
  ratePct: 2.4,
  termMonths: 240,
  startDate: '2020-12-01',
  schedule: {
    payoffDate: '2040-12-01',
    monthlyPayment: 865.01,
    monthsElapsed: 72,
    monthsRemaining: 168,
    modelledBalance: 123_323.87,
    paidPrincipal: 71_676.13,
    paidInterest: 42_505.8,
    totalInterest: 64_504.39,
    progressPct: 37,
    currentPrincipal: 618.37,
    currentInterest: 246.65,
    points,
  },
};

const house = { accountId: 'acc-house', name: 'Résidence principale', loan };

function realEstate(properties: unknown[]) {
  get.mockImplementation(async (path: string) =>
    path === '/real-estate' ? { properties, loans: [loan], totals: {} } : [],
  );
}

function renderDetails() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <LoanDetails account={{ id: 'acc-loan', type: 'loan' } as never} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** The locale writes thousands with a narrow no-break space. */
const text = () => (document.body.textContent ?? '').replace(/[\u202f\u00a0]/g, ' ');

async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

describe('a loan opens on its terms', () => {
  it('shows what is still owed, the monthly split, the rate and the end of the loan', async () => {
    realEstate([house]);
    renderDetails();
    await settle();

    const page = text();
    expect(page).toContain('123 323,87');
    expect(page).toContain('865,01');
    expect(page).toContain('618,37');
    expect(page).toContain('246,65');
    expect(page).toContain('2,40');
    expect(page).toContain('Intérêts déjà payés');
    expect(page).not.toContain('Performance');
  });

  it('links the loan to the property it funds', async () => {
    realEstate([house]);
    renderDetails();
    await settle();

    const link = screen.getByRole('link', { name: 'Finance Résidence principale' });
    expect(link.getAttribute('href')).toBe('/immobilier/compte/acc-house');
  });

  it('offers no link for a loan that funds nothing', async () => {
    realEstate([]);
    renderDetails();
    await settle();

    expect(screen.queryByRole('link')).toBeNull();
    expect(text()).toContain('123 323,87');
  });
});

describe('the stated balances of a debt', () => {
  const rows = (balance: string) => [
    { id: 'b1', date: '2026-12-28T00:00:00.000Z', balance, currency: 'EUR' },
  ];

  function history(liability: boolean, balance = '123323.87') {
    get.mockImplementation(async () => rows(balance));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <BalanceHistory accountId="acc" onChanged={() => {}} liability={liability} />
      </QueryClientProvider>,
    );
  }

  it('carry the sign of the total above them', async () => {
    history(true);
    await settle();
    expect(document.body.textContent).toMatch(/-123\s?323,87/);
  });

  it('stay negative for a debt typed as a negative balance', async () => {
    history(true, '-123323.87');
    await settle();
    expect(document.body.textContent).toMatch(/-123\s?323,87/);
    expect(document.body.textContent).not.toMatch(/--/);
  });

  it('stay as typed on any other account', async () => {
    history(false);
    await settle();
    expect(document.body.textContent).not.toMatch(/-123\s?323,87/);
    expect(document.body.textContent).toMatch(/123\s?323,87/);
  });
});
