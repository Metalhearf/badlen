import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactElement } from 'react';
import i18n from '../i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AllocationCard, cellLabel } from './AllocationCard';
import { GhostBlock, GhostFixtureProvider } from './ghost/GhostPage';

// The card keeps its view in the address, so it needs a router around it.
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

// Intl uses narrow no-break spaces; compare on plain ones.
const plain = (s: string) => s.replace(/\s/g, ' ');

const account = (
  id: string,
  name: string,
  type: string,
  assetClass: string,
  valueEur: string,
  realEstateKind: string | null = null,
) => ({ id, name, type, assetClass, valueEur, realEstateKind }) as never;

// The `overdraft` shape of the comprehension review: a 240 000 home, its 123 323,87
// loan, and a current account 1 200 in the red.
const overdrawn = [
  account('a1', 'Residence principale', 'real_estate', 'real_estate', '240000.00'),
  account('a2', 'Compte courant', 'checking', 'cash', '-1200.00'),
  account('a3', 'Pret immobilier', 'loan', 'real_estate', '-123323.87'),
];
const netWorth = { gross: '240000.00', liabilities: '124523.87', net: '115476.13' };

/**
 * Pick a grouping, which is this card's own `<select>` and not a pair of chips: the
 * three readings are one control, and the chips beside it choose a drawing.
 */
async function groupBy(label: string) {
  await act(async () => {
    // The trigger names the reading currently chosen, so it is found by the one on show
    // rather than by a fixed word.
    fireEvent.click(screen.getByRole('button', { expanded: false, name: /^Par / }));
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('option', { name: label }));
  });
}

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

  // An overdraft dropped rather than counted is a ring announcing 240 000 while the
  // API's gross says 238 800.
  it('draws the assets, and reports a red balance instead of dropping it', () => {
    render(<AllocationCard accounts={overdrawn} netWorth={netWorth} />);

    // Grouped by asset class, the default: the cash class carries the overdraft.
    expect(rows()).toEqual(['Immobilier 100,0 % 240 k€', 'Liquidités -0,5 % -1,2 k€']);
    // The ring's centre reads "assets", not "total", and holds gross assets: the
    // same 240 000 the API serves, and not 240 000 by the luck of a filter.
    const centre = screen.getByText('Actifs');
    expect(plain(centre.nextElementSibling?.textContent ?? '')).toBe('240 k€');
  });

  it('draws its ring as a plain circle in a skeleton, without recharts', () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <GhostFixtureProvider fixture={{}}>
          <GhostBlock label="Chargement">
            <AllocationCard accounts={overdrawn} netWorth={netWorth} />
          </GhostBlock>
        </GhostFixtureProvider>
      </QueryClientProvider>,
    );
    expect(container.querySelector('.recharts-responsive-container')).toBeNull();
    expect(container.querySelector('circle')).not.toBeNull();
  });

  /**
   * Grouped by type, a share of paper real estate is its own category and not a house.
   *
   * The rule is `accountCategoryOf` in the shared package, and this ring has to answer it
   * because the wealth list on the sidebar beside it does: the two are on one screen, and
   * a category that exists in one of them and not in the other is the same portfolio told
   * two ways. Grouped by asset class, one line below, both are still property, which is
   * true, and is what that grouping is for.
   */
  it('files a share of paper real estate apart from the walls, grouped by type', async () => {
    const mixed = [
      account('a1', 'Residence principale', 'real_estate', 'real_estate', '240000.00'),
      account('a2', 'SCPI Pierre Tranquille', 'real_estate', 'real_estate', '60000.00', 'scpi'),
    ];
    render(
      <AllocationCard
        accounts={mixed}
        netWorth={{ gross: '300000.00', liabilities: '0.00', net: '300000.00' }}
      />,
    );

    await groupBy("Par type d'actif");
    expect(rows()).toEqual(['Immobilier 80,0 % 240 k€', 'Pierre-papier 20,0 % 60 k€']);

    await groupBy("Par classe d'actifs");
    expect(rows()).toEqual(['Immobilier 100,0 % 300 k€']);
  });

  // The note is the mark's own name, so it is read from the accessibility tree and
  // not from a paragraph: it is no longer written out at the foot of the card, it is
  // an explanation asked for beside the title.
  it('names the gap with net worth, and its amount, in the mark beside the title', () => {
    render(<AllocationCard accounts={overdrawn} netWorth={netWorth} />);
    const dot = screen.getByRole('img', { name: /Actifs uniquement/ });
    expect(plain(dot.getAttribute('aria-label') ?? '')).toBe(
      "Actifs uniquement : les 124 524 € de dettes ne sont pas déduits ici, d'où l'écart avec le patrimoine net.",
    );
    // Beside the heading, and inside the same wrapping item as it: the mark explains
    // the title, and a mark free to wrap on its own is a title cut in two.
    const heading = screen.getByRole('heading', { name: 'Allocation' });
    expect(heading.parentElement?.contains(dot)).toBe(true);
    // And nowhere else: the paragraph under the legend is gone, not duplicated.
    expect(screen.queryByText(/Actifs uniquement/)).toBeNull();
  });

  it('shows no mark at all when there is no gap', () => {
    const debtFree = [account('a1', 'Livret A', 'savings', 'cash', '12000.00')];
    render(
      <AllocationCard
        accounts={debtFree}
        netWorth={{ gross: '12000.00', liabilities: '0.00', net: '12000.00' }}
      />,
    );
    expect(screen.queryByRole('img', { name: /Actifs uniquement/ })).toBeNull();
    expect(screen.queryByText(/Actifs uniquement/)).toBeNull();
    expect(rows()).toEqual(['Liquidités 100,0 % 12 k€']);
  });

  /**
   * Past six entries the legend lays out columns at a 340px floor each, so a name is never
   * squeezed to a letter at 1024px. As classes, because jsdom answers no container query.
   */
  it('lays a long legend in columns no narrower than 340px', async () => {
    const many = Array.from({ length: 7 }, (_, i) =>
      account(`a${i}`, `Compte ${i}`, 'checking', 'cash', `${1000 * (i + 1)}.00`),
    );
    const total = { gross: '28000.00', liabilities: '0.00', net: '28000.00' };
    const { container } = render(<AllocationCard accounts={many.slice(0, 6)} netWorth={total} />);
    await groupBy('Par actif');
    const legend = () => container.querySelector('ul')!;
    expect(legend().className).not.toContain('minmax');

    cleanup();
    const again = render(<AllocationCard accounts={many} netWorth={total} />);
    await groupBy('Par actif');
    expect(again.container.querySelector('ul')!.className).toContain(
      'minmax(min(100%,21.25rem),1fr)',
    );
    const amount = [...again.container.querySelector('li')!.querySelectorAll('span')].at(-1)!;
    expect(amount.className).toContain('@max-[15rem]/row:hidden');
  });

  /**
   * The legend is a column of shares under a ring that is all of the assets, so it has
   * to add up to a hundred. Rounding each share on its own does not: on both of the
   * real portfolios this was measured against, the four shares came to a hundred and
   * one tenth. The shape below is that case, in figures that can be checked by hand.
   *
   * 48 360 + 31 060 + 14 980 + 5 600 of a hundred thousand: 48.36, 31.06, 14.98 and 5.6
   * per cent exactly, which round on their own to 48.4 + 31.1 + 15.0 + 5.6.
   */
  it('prints a legend that adds up to a hundred', () => {
    const mixed = [
      account('a1', 'PEA', 'pea', 'equities', '48360.00'),
      account('a2', 'Compte courant', 'checking', 'cash', '31060.00'),
      account('a3', 'BTC', 'crypto_wallet', 'crypto', '14980.00'),
      account('a4', 'Crowdlending', 'crowdlending', 'bonds', '5600.00'),
    ];
    render(
      <AllocationCard
        accounts={mixed}
        netWorth={{ gross: '100000.00', liabilities: '0.00', net: '100000.00' }}
      />,
    );
    const shares = rows().map((r) => Number(/(-?[\d,]+) %/.exec(r)![1]!.replace(',', '.')));
    expect(shares).toEqual([48.4, 31, 15, 5.6]);
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 9);
  });

  /**
   * And the tenth handed out never leaves the ring: an overdraft is not part of the
   * hundred, so it keeps its own rounding beside the shares rather than being
   * apportioned with them.
   */
  it('leaves a red balance out of the apportionment', () => {
    render(<AllocationCard accounts={overdrawn} netWorth={netWorth} />);
    expect(rows()).toEqual(['Immobilier 100,0 % 240 k€', 'Liquidités -0,5 % -1,2 k€']);
  });
});

/**
 * What a block of the Blocs view writes inside itself.
 *
 * Through `cellLabel` and not through a render: recharts lays a treemap out from the
 * size its `ResponsiveContainer` measures, and under jsdom that size is zero, so no
 * block is ever drawn here. The decision is what can be tested, and it is the decision
 * that carries the rules, the order the owner asked for, and a label that has to behave
 * deliberately rather than run over the block next to it.
 *
 * The sizes below are the inner box, the block minus its gutter, which is what
 * `TreeCell` hands over.
 */
describe('the label written inside a block', () => {
  const figures = '240 k€ · 100 %';

  it('writes the category first, then the amount and the share', () => {
    expect(cellLabel({ width: 200, height: 60 }, 'Immobilier', figures)).toEqual({
      name: 'Immobilier',
      figures,
    });
  });

  it('keeps the category alone when the block is too short for two lines', () => {
    expect(cellLabel({ width: 200, height: 25 }, 'Immobilier', figures)).toEqual({
      name: 'Immobilier',
      figures: null,
    });
  });

  // Cut rather than overflow, and never on the figures: a truncated amount is a wrong
  // amount, where a truncated name is still a name.
  it('cuts a name that is too long and drops the figures that do not fit', () => {
    expect(cellLabel({ width: 70, height: 60 }, 'Crowdlending', figures)).toEqual({
      name: 'Crowdle…',
      figures: null,
    });
  });

  it('never lets the cut fall on a separator', () => {
    expect(cellLabel({ width: 76, height: 25 }, 'Actions / ETF', figures)).toEqual({
      name: 'Actions…',
      figures: null,
    });
  });

  // The root of the tree goes through the same drawing as the blocks, with no name.
  it('writes nothing for a node with no name', () => {
    expect(cellLabel({ width: 200, height: 60 }, undefined, null)).toBeNull();
    expect(cellLabel({ width: 200, height: 60 }, '', figures)).toBeNull();
  });

  it('writes nothing at all when not even a name is left to read', () => {
    expect(cellLabel({ width: 40, height: 60 }, 'Crowdlending', figures)).toBeNull();
    expect(cellLabel({ width: 200, height: 18 }, 'Immobilier', figures)).toBeNull();
  });
});
