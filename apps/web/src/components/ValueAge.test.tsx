import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../i18n';
import { ValueAgeMark } from './ValueAge';
import { AccountTableRow } from './accountRows';
import type { AccountRow } from '../lib/accounts';

// A fixed "today" so an age is asserted rather than observed.
const TODAY = new Date('2026-08-01T10:00:00.000Z');

const row = (over: Partial<AccountRow> = {}): AccountRow => ({
  id: 'acc-1',
  name: 'Appartement',
  type: 'real_estate',
  institution: null,
  currency: 'EUR',
  iban: null,
  bic: null,
  assetClass: 'real_estate',
  valueEur: '320000',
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
  unpricedHoldings: 0,
  pricedHoldings: 0,
  balanceAsOf: null,
  ...over,
});

function renderRow(account: AccountRow) {
  return render(
    <MemoryRouter>
      <table>
        <tbody>
          <AccountTableRow
            account={account}
            onSync={() => {}}
            syncing={false}
            onEdit={() => {}}
            onArchive={() => {}}
            archiving={false}
            onDelete={() => {}}
          />
        </tbody>
      </table>
    </MemoryRouter>,
  );
}

describe('ValueAgeMark', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TODAY);
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('dit l age en clair, dans l unite qui se lit', () => {
    render(<ValueAgeMark date="2021-04-18" />);
    expect(screen.getByText('il y a 5 ans')).toBeTruthy();
  });

  it('parle aussi d une valeur ecrite ce matin, parce que le fait vaut dans les deux sens', () => {
    // No threshold anywhere: an age is shown because it is true, not because it
    // has become worth worrying about. Staying silent under some bound would be a
    // threshold with no name, and the reader could not tell a value typed today
    // from one the product simply says nothing about.
    render(<ValueAgeMark date="2026-08-01" />);
    expect(screen.getByText("aujourd'hui")).toBeTruthy();
  });

  it('dit la date entiere a qui ecoute la page', () => {
    render(<ValueAgeMark date="2021-04-18" />);
    // The token on its own is a stray duration once it leaves the column that
    // gives it meaning, which is exactly what a screen reader gets.
    const spoken = screen.getByText(/Valeur saisie le/);
    expect(spoken.className).toContain('sr-only');
    expect(spoken.textContent).toContain('2021');
  });

  it('ne rend rien sans date', () => {
    const { container } = render(<ValueAgeMark date={null} />);
    expect(container.textContent).toBe('');
  });

  it('ne porte ni pastille ni couleur d alerte', () => {
    // The whole decision: a stated value getting old is a fact, not a fault. A
    // property has no refresh cadence to be late against, so a warning here would
    // be permanent, and a permanent warning teaches the reader to skip the ones
    // that mean something.
    const { container } = render(<ValueAgeMark date="2015-01-01" />);
    const html = container.innerHTML;
    expect(html).toContain('text-ink-faint');
    expect(html).not.toContain('text-negative');
    expect(html).not.toContain('text-warning');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('[role="status"]')).toBeNull();
  });
});

describe('La ligne de compte du tableau', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TODAY);
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('vieillit un solde saisi a la main a cote de son montant', () => {
    renderRow(row({ balanceAsOf: '2021-04-18' }));
    expect(screen.getByText('il y a 5 ans')).toBeTruthy();
  });

  it('ne dit rien sur un compte titres, dont la fraicheur est celle des cours', () => {
    // Two voices that must not be mistaken for one another: the quote mark is a
    // date in brackets and only appears when a quote is overdue, this one is an
    // age in words and appears whenever a person typed the figure.
    renderRow(
      row({ type: 'pea', assetClass: 'equities', priceAsOf: '2026-07-31', pricedHoldings: 3 }),
    );
    expect(screen.queryByText(/il y a/)).toBeNull();
    expect(screen.queryByText(/aujourd/)).toBeNull();
  });
});
