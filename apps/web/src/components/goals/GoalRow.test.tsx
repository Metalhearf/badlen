import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import type { Funding, Goal } from '../../lib/goals';

installLocalStorage();

const i18n = (await import('../../i18n')).default;
const { GoalRow } = await import('./GoalRow');

const GOAL: Goal = {
  id: 'g1',
  kind: 'project',
  name: 'Changer la voiture',
  icon: null,
  targetAmount: '6000.00',
  monthlyExpenses: null,
  monthsCovered: null,
  horizonMonths: null,
  contributionAmount: null,
  contributionFrequency: null,
  accountIds: [],
  createdAt: '2026-01-01T00:00:00.000Z',
};

const FUNDING: Funding = {
  funded: '0.00',
  target: '6000.00',
  ratio: 0,
  gap: '-6000.00',
  state: 'under',
  accounts: [],
  missing: 0,
};

function renderRow() {
  const onEdit = vi.fn();
  render(
    <ul>
      <GoalRow goal={GOAL} funding={FUNDING} onEdit={onEdit} onDelete={vi.fn()} deleting={false} />
    </ul>,
  );
  return { onEdit };
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(cleanup);

/** The phone's one button for the two actions; jsdom has no width, so both sets render. */
describe('GoalRow: the actions under one button', () => {
  it('opens on a press, edits, and closes', () => {
    const { onEdit } = renderRow();
    const more = screen.getByRole('button', { name: 'Modifier ou supprimer' });
    expect(more.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    // The second "Modifier" is the menu's: the first is the wide screen's icon.
    fireEvent.click(screen.getAllByRole('button', { name: 'Modifier' })[1]!);

    expect(onEdit).toHaveBeenCalledOnce();
    expect(more.getAttribute('aria-expanded')).toBe('false');
  });

  it('asks before deleting, and Escape closes with focus back on the button', () => {
    renderRow();
    const more = screen.getByRole('button', { name: 'Modifier ou supprimer' });

    fireEvent.click(more);
    fireEvent.keyDown(screen.getAllByRole('button', { name: 'Supprimer' })[1]!, {
      key: 'Escape',
    });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(more);

    fireEvent.click(more);
    fireEvent.click(screen.getAllByRole('button', { name: 'Supprimer' })[1]!);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

// Security audit of 26 December 2026, low finding: a restored icon named `__proto__` or
// `constructor` was read as a glyph and threw on every visit to the goals page.
describe('GoalRow: an icon name that is not one of ours', () => {
  it.each(['__proto__', 'constructor', 'hasOwnProperty'])('%s draws the fallback mark', (icon) => {
    render(
      <ul>
        <GoalRow
          goal={{ ...GOAL, icon }}
          funding={FUNDING}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          deleting={false}
        />
      </ul>,
    );
    expect(screen.getByText('Changer la voiture')).toBeTruthy();
  });
});
