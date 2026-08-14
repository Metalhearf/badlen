import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

class FakeApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}
vi.mock('../lib/api', () => ({ api: {}, ApiError: FakeApiError }));

const { LoadError } = await import('./LoadError');

/**
 * The one thing every page says when its data did not arrive.
 *
 * Three obligations, and they are what the tests below are: name what happened,
 * promise nothing is lost, and offer the way out. A reader who is told only that
 * something failed is a reader who reloads, and a reload on the transactions screen
 * costs them the filters they had typed.
 */

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});
afterEach(cleanup);

const setOnline = (value: boolean) =>
  Object.defineProperty(navigator, 'onLine', { value, configurable: true });

describe('a failed load', () => {
  it('tells a server that did not answer apart from a browser with no network', () => {
    setOnline(true);
    render(<LoadError error={new FakeApiError(502, 'Bad Gateway')} />);
    expect(screen.getByRole('alert').textContent).toContain("Le serveur n'a pas répondu");

    cleanup();
    setOnline(false);
    render(<LoadError error={new TypeError('Failed to fetch')} />);
    expect(screen.getByRole('alert').textContent).toContain('connecté au réseau');
  });

  it('never puts the failure in front of the reader', () => {
    setOnline(true);
    render(<LoadError error={new FakeApiError(500, 'connect ECONNREFUSED 127.0.0.1:5432')} />);
    const text = screen.getByRole('alert').textContent ?? '';
    expect(text).not.toContain('ECONNREFUSED');
    expect(text).not.toMatch(/50[02]/);
  });

  it('says the data is still there, which is the reason not to panic', () => {
    setOnline(true);
    render(<LoadError error={new FakeApiError(500, 'boom')} />);
    expect(screen.getByRole('alert').textContent).toContain("Rien n'est perdu");
  });

  it('asks again where it is asked to, and shows the wait while it does', () => {
    setOnline(true);
    const retry = vi.fn();
    const { rerender } = render(
      <LoadError error={new FakeApiError(500, 'boom')} onRetry={retry} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(retry).toHaveBeenCalledTimes(1);

    rerender(<LoadError error={new FakeApiError(500, 'boom')} onRetry={retry} retrying />);
    const button = screen.getByRole('button') as HTMLButtonElement;
    expect(button.textContent).toBe('Nouvelle tentative…');
    expect(button.disabled).toBe(true);
  });

  it('offers no button when the caller has nothing to retry with', () => {
    setOnline(true);
    render(<LoadError error={new FakeApiError(500, 'boom')} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
