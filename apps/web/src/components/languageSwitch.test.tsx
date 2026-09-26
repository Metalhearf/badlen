import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../i18n';
import { ArchivedBadge } from './accounts/AssetsTable';
import { ProtectedRoute } from './ProtectedRoute';

// The gate only reads `loading`; the provider itself would want a fetch.
vi.mock('../auth/AuthProvider', () => import('../test/doubles/auth'));
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: null, loading: true }));
/**
 * Two strings that were written straight into the markup and so stayed French for
 * every reader. They are here rather than left to the sweep in i18n/parity.test.ts
 * because that sweep proves nobody hard-codes a string; this proves the two that
 * were hard-coded now actually change with the language.
 */
describe('what a reader in English sees', () => {
  afterEach(cleanup);
  afterAll(async () => {
    await i18n.changeLanguage('fr');
  });

  it('reads the archived badge in its own language', async () => {
    await i18n.changeLanguage('fr');
    render(<ArchivedBadge />);
    expect(screen.getByText('Archivé')).toBeTruthy();
    cleanup();

    await i18n.changeLanguage('en');
    render(<ArchivedBadge />);
    expect(screen.getByText('Archived')).toBeTruthy();
  });

  it('reads the opening screen in its own language', async () => {
    // The gate the app shows before it knows whether anyone is signed in: the very
    // first words of the product, and they were French whatever the reader picked.
    await i18n.changeLanguage('fr');
    render(
      <MemoryRouter>
        <ProtectedRoute />
      </MemoryRouter>,
    );
    expect(screen.getByText('Chargement…')).toBeTruthy();
    cleanup();

    await i18n.changeLanguage('en');
    render(
      <MemoryRouter>
        <ProtectedRoute />
      </MemoryRouter>,
    );
    expect(screen.getByText('Loading…')).toBeTruthy();
  });
});
