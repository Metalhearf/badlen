import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { AllocationCard } from './AllocationCard';

// Intl uses narrow no-break spaces; compare on plain ones.
const plain = (s: string) => s.replace(/\s/g, ' ');

// jsdom has no ResizeObserver, which recharts' ResponsiveContainer constructs on
// mount. The ring itself has no size to measure here; what this file asserts on is
// the legend, the centre label and the note, all plain DOM.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as never;

const account = (id: string, name: string, type: string, assetClass: string, valueEur: string) =>
  ({ id, name, type, assetClass, valueEur }) as never;

// The `overdraft` shape of the comprehension review: a 240 000 home, its 123 323,87
// loan, and a current account 1 200 in the red.
const overdrawn = [
  account('a1', 'Residence principale', 'real_estate', 'real_estate', '240000.00'),
  account('a2', 'Compte courant', 'checking', 'cash', '-1200.00'),
  account('a3', 'Pret immobilier', 'loan', 'real_estate', '-123323.87'),
];
const netWorth = { gross: '240000.00', liabilities: '124523.87', net: '115476.13' };

// One legend row as "<label> <share> <amount>", from its own cells.
const rows = () =>
  [...document.querySelectorAll('li')].map((li) =>
    [...li.querySelectorAll('span')]
      .map((s) => plain(s.textContent ?? '').trim())
      .filter(Boolean)
      .join(' '),
  );

describe('AllocationCard', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });

  afterEach(cleanup);

  // Regression, defect C: the card dropped every non-positive account and divided
  // by the remainder, so the overdraft vanished and the ring announced 240 000
  // while the API's gross said 238 800.
  it('draws the assets, and reports a red balance instead of dropping it', () => {
    render(<AllocationCard accounts={overdrawn} netWorth={netWorth} />);

    // Grouped by asset class, the default: the cash class carries the overdraft.
    expect(rows()).toEqual([
      'Immobilier / Crowdlending 100,0 % 240 k €',
      'Liquidités -0,5 % -1,2 k €',
    ]);
    // The ring's centre reads "assets", not "total", and holds gross assets: the
    // same 240 000 the API serves, no longer 240 000 by the luck of a filter.
    const centre = screen.getByText('Actifs');
    expect(plain(centre.nextElementSibling?.textContent ?? '')).toBe('240 k €');
  });

  it('names the gap with net worth, and its amount, under the legend', () => {
    render(<AllocationCard accounts={overdrawn} netWorth={netWorth} />);
    const note = screen.getByText(/Actifs seuls/);
    expect(plain(note.textContent ?? '')).toBe(
      "Actifs seuls. Les 124 524 € de dettes n'y sont pas déduits : c'est l'écart avec le patrimoine net.",
    );
  });

  it('says nothing about a gap when there is none', () => {
    const debtFree = [account('a1', 'Livret A', 'savings', 'cash', '12000.00')];
    render(
      <AllocationCard
        accounts={debtFree}
        netWorth={{ gross: '12000.00', liabilities: '0.00', net: '12000.00' }}
      />,
    );
    expect(screen.queryByText(/Actifs seuls/)).toBeNull();
    expect(rows()).toEqual(['Liquidités 100,0 % 12 k €']);
  });
});
