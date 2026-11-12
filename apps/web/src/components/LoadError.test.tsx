import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { LoadError } from './LoadError';

installLocalStorage();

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
const alertText = () => screen.getByRole('alert').textContent ?? '';

describe('a failed load', () => {
  it('tells a server that could not answer apart from a browser with no network', () => {
    setOnline(true);
    render(<LoadError />);
    expect(alertText()).toContain("Le serveur n'a pas pu répondre");

    cleanup();
    setOnline(false);
    render(<LoadError />);
    expect(alertText()).toContain('plus connecté à Internet');
  });

  it('follows the browser back onto the network without being told twice', () => {
    setOnline(false);
    render(<LoadError />);
    expect(alertText()).toContain('plus connecté à Internet');

    setOnline(true);
    fireEvent(window, new Event('online'));
    expect(alertText()).toContain("Le serveur n'a pas pu répondre");
  });

  it('says the data is still there, which is the reason not to panic', () => {
    setOnline(true);
    render(<LoadError />);
    expect(alertText()).toContain("Rien n'est perdu");
  });

  it('asks again where it is asked to, and shows the wait while it does', () => {
    setOnline(true);
    const retry = vi.fn();
    const { rerender } = render(<LoadError onRetry={retry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(retry).toHaveBeenCalledTimes(1);

    rerender(<LoadError onRetry={retry} retrying />);
    const button = screen.getByRole('button') as HTMLButtonElement;
    expect(button.textContent).toBe('Nouvelle tentative…');
    // Refused rather than disabled, which would drop the focus to the page.
    fireEvent.click(button);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(button.getAttribute('aria-disabled')).toBe('true');
  });

  it('offers no button when the caller has nothing to retry with', () => {
    setOnline(true);
    render(<LoadError />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says the same thing in English', async () => {
    setOnline(true);
    await i18n.changeLanguage('en');
    render(<LoadError onRetry={() => undefined} />);
    expect(alertText()).toContain('This data could not be loaded');
    expect(screen.getByRole('button').textContent).toBe('Try again');
  });
});
