import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../../test/localStorage';
import type { AccountRow } from '../../lib/accounts';

installLocalStorage();

const { WealthOverview } = await import('./WealthOverview');
const { splitAccountsByCategory } = await import('../../lib/wealthScreen');
const i18n = (await import('../../i18n')).default;

const ACCOUNT = {
  id: 'acc-1',
  name: 'PEA Banque du Toucan',
  type: 'pea',
  institution: null,
  currency: 'EUR',
  assetClass: 'equities',
  valueEur: '8000.00',
  archived: false,
} as unknown as AccountRow;

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(cleanup);

async function renderWith(accounts: AccountRow[]) {
  await act(async () => {
    render(
      <MemoryRouter>
        <WealthOverview split={splitAccountsByCategory(accounts)} />
      </MemoryRouter>,
    );
  });
  return screen.getByRole('link', { name: new RegExp(i18n.t('wealth:accounts.complete')) });
}

/**
 * The one action of the screen is loud on an empty wealth and quiet on a full one, which
 * is the only thing on this screen that changes with what the reader owns.
 */
describe('the way in to adding something', () => {
  it('is filled while there is nothing yet', async () => {
    const link = await renderWith([]);
    expect(link.firstElementChild?.className).toContain('bg-brand');
  });

  it('is outlined once there is a wealth to read', async () => {
    const link = await renderWith([ACCOUNT]);
    const className = link.firstElementChild?.className ?? '';
    expect(className).not.toContain('bg-brand');
    expect(className).toContain('border');
  });
});

// It said "0,0 %" in the legend and the running share, and "100 %" on the total, of 0 €.
describe('a wealth of 0 €', () => {
  it('writes no share, since there is nothing to share out', async () => {
    await renderWith([{ ...ACCOUNT, type: 'checking', valueEur: '0.00' } as AccountRow]);

    expect(document.body.textContent).toContain('0,00');
    expect(document.body.textContent).not.toMatch(/%/);
  });
});

describe('the sum under the net worth', () => {
  it('writes what is owned and what is owed on two lines, the debt with its sign', async () => {
    await renderWith([
      ACCOUNT,
      { ...ACCOUNT, id: 'acc-2', type: 'loan', valueEur: '-3000.00' } as AccountRow,
    ]);
    const lines = [...document.querySelectorAll('dl > *')].map((e) =>
      e.textContent?.replace(/\s/g, ' '),
    );
    expect(lines).toEqual(['Actifs', '8 000,00 €', 'Dettes', '-3 000,00 €']);
  });
});

// Inline, the description wrapped a pocket's row onto a second line its families never take.
describe("a pocket's description", () => {
  it('sits behind a mark that opens on focus and closes on Escape', async () => {
    await renderWith([ACCOUNT]);
    const hint = i18n.t('wealth:accounts.pocket.investedHint');
    expect(document.body.textContent).not.toContain(hint);

    const mark = screen.getAllByRole('img', { name: hint })[0]!;
    act(() => mark.focus());
    expect(screen.getByRole('tooltip').textContent).toBe(hint);
    fireEvent.keyDown(mark, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});

describe('a statement row pointed at', () => {
  it('writes its family in the centre of the ring, and the total again on release', async () => {
    await renderWith([
      ACCOUNT,
      { ...ACCOUNT, id: 'acc-2', type: 'livret_a', valueEur: '2000.00' } as AccountRow,
    ]);
    const row = screen.getAllByRole('link')[1]!.closest<HTMLElement>('[data-segment]')!;
    const centre = () => document.querySelector('.pointer-events-none')!.textContent;
    expect(centre()).toMatch(/^Actifs10\s*k€$/);

    fireEvent.mouseEnter(row);
    expect(row.className).toContain('bg-surface-2');
    expect(centre()).toMatch(/\d\s*k€\d+\s*%$/);
    expect(centre()).not.toContain('Actifs');

    fireEvent.mouseLeave(row);
    expect(centre()).toMatch(/^Actifs/);
  });
});
