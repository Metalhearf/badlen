import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Button, Chip, Select, TabsBar, TextField } from '../components/ui';
import { RowIconButton } from '../components/RowIconButton';
import { TransactionButtons } from '../components/accounts/operations/operationControls';
import { CategorySelect } from '../components/accounts/operations/CategorySelect';
import { IconPicker } from '../components/goals/IconPicker';
import { LineRepairDialog } from '../components/accounts/LineRepairDialog';
import { AddLotDialog } from '../components/accounts/AddLotDialog';
import { BudgetSankey } from '../components/tools/BudgetSankey';
import { AccountPicker } from '../components/goals/AccountPicker';
import type { AccountRow } from '../lib/accounts';
import { Sparkline } from '../components/accounts/Sparkline';
import type { TxRow } from '../lib/movements';
import i18n from '../i18n';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const withQuery = (node: ReactNode) =>
  render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);

/**
 * The 36px touch floor, on the controls that were measured under it and corrected.
 *
 * Whether a rendered target really is 36 square is a question only a browser answers, and
 * `tools/touch.mjs` is what asks it on a coarse pointer, page by page. What this file adds
 * is the one thing the sweep cannot do: fail in `pnpm test` when the floor is deleted from
 * a control that had to be given one, rather than the next full sweep finding it again
 * months later.
 *
 * Reading the sources and asking whether the file mentions the utility anywhere is worth
 * little: the floor taken off two named controls leaves twenty-one tests green, because
 * other elements of the same files still carry the string. So each control is rendered
 * here and asked for its own class list, and the spelling rules, the floor behind a
 * breakpoint, `any-pointer`, a slider
 * with no floor, an exemption with no argument, are `badlen/touch-floor` in
 * tools/eslint-rules, which reads values off the syntax tree instead of text off a file.
 */

/** The floor, as the element itself carries it. `min-w` only where a square is owed. */
function expectFloor(element: Element, { square = false } = {}) {
  const classes = element.className.split(/\s+/);
  expect(classes).toContain('pointer-coarse:min-h-9');
  if (square) expect(classes).toContain('pointer-coarse:min-w-9');
}

const TX: TxRow = {
  id: 'tx-1',
  date: '2026-03-04',
  amount: '-42.00',
  label: 'Boulangerie',
  type: 'expense',
  accountId: 'acc-1',
  accountName: 'Compte courant',
  categoryId: null,
};

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

describe('the four shapes the rest of the app is built from', () => {
  it('is on the house button', () => {
    render(<Button>Enregistrer</Button>);
    expectFloor(screen.getByRole('button', { name: 'Enregistrer' }));
    cleanup();
  });

  it('is on the house chip', () => {
    render(<Chip>Mois</Chip>);
    expectFloor(screen.getByRole('button', { name: 'Mois' }), { square: true });
    cleanup();
  });

  it('is on the house field, 42px on its own padding', () => {
    render(<TextField label="Montant" />);
    expectFloor(screen.getByLabelText('Montant'));
    cleanup();
  });

  it('is on the entry of a tab bar, which is the rail entry on a phone', () => {
    render(<TabsBar items={[{ key: 'a', label: 'Lignes' }]} active="a" onSelect={() => {}} />);
    expectFloor(screen.getByRole('tab', { name: 'Lignes' }));
    cleanup();
  });
});

/**
 * The entry of a list, which is a target no page-at-rest sweep can see: a `Select` entry is
 * 32px on its own padding, and a list that is not open draws nothing at all. It is the same
 * entry in every list of the app, which is why the primitive is asked rather than a caller.
 */
describe('the house dropdown', () => {
  it('is on its trigger', () => {
    render(
      <Select
        value="a"
        onChange={() => {}}
        options={[{ value: 'a', label: 'Tout' }]}
        ariaLabel="Période"
      />,
    );
    expectFloor(screen.getByRole('button', { name: /, Période$/ }));
    cleanup();
  });

  it('is on the entries the trigger opens', () => {
    render(
      <Select
        value="a"
        onChange={() => {}}
        options={[
          { value: 'a', label: 'Tout' },
          { value: 'b', label: 'Ce mois' },
        ]}
        ariaLabel="Période"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /, Période$/ }));
    const list = screen.getByRole('listbox');
    for (const option of within(list).getAllByRole('option')) expectFloor(option);
    cleanup();
  });
});

describe('the row action every list is supposed to use', () => {
  it('is on RowIconButton', () => {
    render(
      <RowIconButton label="Corriger la ligne Air Liquide" onClick={() => {}}>
        <span />
      </RowIconButton>,
    );
    expectFloor(screen.getByRole('button', { name: 'Corriger la ligne Air Liquide' }), {
      square: true,
    });
    cleanup();
  });
});

/**
 * The operations table drew its own icon button beside `RowIconButton`, which has carried
 * the floor all along, and the copy did not: six hundred targets of 32 square on one page
 * came from that single divergence. Both shapes are asked here, the dense one of the table
 * and the roomy one of the record list.
 */
describe("the operations table's own copy of it", () => {
  const actions = { onNote: () => {}, onEdit: () => {}, onDelete: () => {} };

  it('is on the three gestures of a dense row', () => {
    render(<TransactionButtons tx={TX} {...actions} />);
    for (const button of screen.getAllByRole('button')) expectFloor(button, { square: true });
    cleanup();
  });

  it('draws the roomy row at 36 square outright, no pointer asked', () => {
    render(<TransactionButtons tx={TX} {...actions} roomy />);
    for (const button of screen.getAllByRole('button')) {
      const classes = button.className.split(/\s+/);
      expect(classes).toContain('h-9');
      expect(classes).toContain('w-9');
    }
    cleanup();
  });

  it('is on the category box of a row, 27px of box under a finger', () => {
    render(
      <CategorySelect
        tx={TX}
        categories={[{ id: 'c-1', name: 'Courses', parentId: null }]}
        onChange={() => {}}
      />,
    );
    expectFloor(screen.getByRole('combobox'));
    cleanup();
  });
});

describe("the square that opens a goal's icons", () => {
  it('is on every icon of the picker', () => {
    render(<IconPicker value={null} onChange={() => {}} />);
    for (const button of screen.getAllByRole('button')) expectFloor(button, { square: true });
    cleanup();
  });
});

describe('closing a panel of a held line', () => {
  it('is on the cross of the repair dialog', () => {
    withQuery(
      <LineRepairDialog
        name="Air Liquide"
        kind="stock"
        ticker={null}
        onClose={() => {}}
        accountId="acc-1"
        holdingId="h-1"
        editable={{
          quantity: '10',
          costBasis: '1000',
          feesTotal: null,
          ter: null,
          worthlessAt: null,
          entryDate: null,
        }}
        fromLots={false}
        feesFromLots={false}
        heldQuantity="10"
        heldCostBasis="1000"
        heldFees="0"
        onDone={() => {}}
      />,
    );
    expectFloor(screen.getByRole('button', { name: 'Fermer' }), { square: true });
    cleanup();
  });
});

/**
 * The way to a first line, from the order form: a perimeter holding none offers the link
 * to where one is created, and that link is the only target of an otherwise empty dialog.
 */
describe('the order form of a perimeter that holds no line', () => {
  it('is on the link out to where a line is created', () => {
    withQuery(
      <MemoryRouter>
        <AddLotDialog
          lines={[]}
          homes={[{ id: 'acc-1', name: 'PEA', path: '/comptes/acc-1' }]}
          loading={false}
          namesAccount={false}
          onClose={() => {}}
        />
      </MemoryRouter>,
    );
    expectFloor(screen.getByRole('link', { name: /PEA/ }));
    cleanup();
  });
});

describe('the budget rows and their delete', () => {
  it('is on every control of a row of the budget tool', () => {
    withQuery(
      <MemoryRouter>
        <BudgetSankey />
      </MemoryRouter>,
    );
    const rows = screen.getAllByRole('textbox');
    expect(rows.length).toBeGreaterThan(0);
    for (const amount of rows) expectFloor(amount);
    cleanup();
  });
});

/** One ordinary account, as the wealth route answers it: a goal may be funded by it. */
const ACCOUNT: AccountRow = {
  id: 'acc-1',
  name: 'Livret A',
  type: 'livret',
  institution: null,
  currency: 'EUR',
  iban: null,
  bic: null,
  assetClass: 'cash',
  valueEur: '8000.00',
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
  balanceAsOf: null,
  unpricedHoldings: 0,
  pricedHoldings: 0,
};

describe('the account rows a goal is built from', () => {
  it('is on the row of a tickable account', () => {
    render(
      <AccountPicker
        filter="project"
        mode="multiple"
        accounts={[ACCOUNT]}
        selected={[]}
        onChange={() => {}}
        otherGoals={[]}
      />,
    );
    expectFloor(screen.getByRole('checkbox', { name: /Livret A/ }).closest('label')!);
    cleanup();
  });
});

/**
 * The trend of a line is a drawing and not a control.
 *
 * `tools/touch.mjs` reported ten targets of 96 by 28 for four iterations running, and they
 * were the sparklines: recharts makes every chart an `<svg role="application" tabindex="0">`,
 * so a sweep sees a focusable thing under the floor. Growing it grows every row, which is a
 * product decision, so what a tap on it does was measured instead: nothing opens, nothing
 * navigates, no text changes. A region that accepts no pointer action is not a target, so
 * the fix was to stop accepting one and let the press fall through to the record card.
 */
describe('the trend drawn beside a held line', () => {
  it('takes no pointer, so the press reaches the record under it', () => {
    const { container } = render(<Sparkline data={[1, 2, 3]} up name="Air Liquide" />);
    const chart = container.firstElementChild!;
    expect(chart.className).toContain('pointer-events-none');
    cleanup();
  });
});
