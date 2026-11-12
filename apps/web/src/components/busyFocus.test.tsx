import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { LoadError } from './LoadError';
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog';
import { ConfirmDialog } from './goals/ConfirmDialog';
import { LoadMore } from './ui';
import { RowIconButton } from './RowIconButton';
import { QualifyButtons, type RowActions } from './accounts/movements/movementRow';
import type { BalanceMovement } from '../lib/movements';

// A focused button that turns disabled drops the focus to the page; waiting, it stays put.

beforeEach(() => i18n.changeLanguage('en'));
afterEach(cleanup);

const waiting = (name: string) => {
  const button = screen.getByRole('button', { name: new RegExp(name) });
  expect(button.hasAttribute('disabled')).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
};

it('keeps the retry of a failed load in reach while it retries', () => {
  render(<LoadError onRetry={() => {}} retrying />);
  waiting(i18n.t('loadError.retrying'));
});

it('keeps the next lot button in reach while it loads', () => {
  render(<LoadMore label="More" onClick={() => {}} loading />);
  waiting(i18n.t('loading'));
});

it('keeps a confirmation in reach while it is carried out', () => {
  render(
    <ConfirmDialog
      title="Delete"
      body="Sure?"
      confirmLabel="Delete it"
      cancelLabel="Keep it"
      busy
      onConfirm={() => {}}
      onCancel={() => {}}
    />,
  );
  waiting('Delete it');
});

it('keeps a deletion in reach while it is carried out', () => {
  render(
    <ConfirmDeleteDialog
      title="Delete"
      name="Row"
      bodySuffix="goes."
      confirmLabel="Delete it"
      pendingLabel="Deleting"
      error={null}
      pending
      onCancel={() => {}}
      onConfirm={() => {}}
    />,
  );
  waiting('Deleting');
});

it('keeps a row action in reach while it is carried out', () => {
  render(
    <RowIconButton label="Sync the row" onClick={() => {}} busy>
      <span />
    </RowIconButton>,
  );
  waiting('Sync the row');
});

it('keeps the answer about a balance step in reach while it is sent', () => {
  const row = { id: 'step', date: '2026-01-31', amount: '10', accountName: 'Book' };
  const actions = { onQualify: () => {}, qualifying: 'step' } as unknown as RowActions;
  render(<QualifyButtons row={row as BalanceMovement} actions={actions} />);
  for (const button of screen.getAllByRole('button')) {
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
  }
});
