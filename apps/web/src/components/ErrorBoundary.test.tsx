import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { retryingLazy } from '../lib/preloadRecovery';
import { RouteErrorBoundary } from './ErrorBoundary';

installLocalStorage();

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});
afterEach(() => {
  cleanup();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

const setOnline = (value: boolean) => {
  Object.defineProperty(navigator, 'onLine', { value, configurable: true });
  window.dispatchEvent(new Event(value ? 'online' : 'offline'));
};
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

describe('a route opened offline', () => {
  it('offers no reload, and comes back by itself with the network', async () => {
    let network = false;
    const Page = retryingLazy(() =>
      network
        ? Promise.resolve({ default: () => <p>La page</p> })
        : Promise.reject(new Error('Failed to fetch dynamically imported module')),
    );
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    render(
      <RouteErrorBoundary resetKey="/apprendre">
        <Suspense fallback={null}>
          <Page />
        </Suspense>
      </RouteErrorBoundary>,
    );
    await settle();
    expect(screen.getByText(/plus connecté à Internet/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();

    network = true;
    await act(async () => setOnline(true));
    await settle();
    expect(screen.getByText('La page')).toBeTruthy();
  });
});
