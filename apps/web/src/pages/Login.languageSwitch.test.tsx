import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../i18n';
import { PREF_LANG_KEY } from '../lib/prefs';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({ login: vi.fn(), register: vi.fn(), demoLogin: vi.fn() }),
}));

vi.mock('../lib/api', () => ({
  api: { get: () => Promise.resolve({ registrationEnabled: true, demoAvailable: false }) },
  ApiError: class ApiError extends Error {},
}));

/**
 * The switch above the sign-in form, now that a language is a fetch.
 *
 * `switchLanguage` is stubbed here on purpose: what it does — fetch the chunk, apply
 * it only once it is in, survive a double click — is held by i18n/localeBundles.test.ts
 * against the real thing. What is held here is the wiring around it, and the wiring is
 * where a failed fetch turns into two buttons that appear broken: the preference must
 * not record a language the app could not show, and the reader must be told rather
 * than left clicking a button that does nothing.
 */
const switchLanguage = vi.fn<(lng: string, onLoaded?: () => void) => Promise<boolean>>();
vi.mock('../i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../i18n')>();
  return {
    ...actual,
    switchLanguage: (lng: string, onLoaded?: () => void) => switchLanguage(lng, onLoaded),
  };
});

// Imported after the mocks so the component picks them up.
const { Login } = await import('./Login');

const mount = () =>
  render(
    <MemoryRouter>
      <Login />
    </MemoryRouter>,
  );

/**
 * The two switch buttons, by the one attribute that is theirs alone. Their label is
 * `fr`/`en` upper-cased in CSS, which jsdom does not apply, so a role query by the
 * name on screen would look for text that is not in the DOM.
 */
const button = (lng: 'fr' | 'en') => {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find(
    (b) => b.textContent === lng,
  );
  if (!found) throw new Error(`no ${lng} language button`);
  return found;
};

describe('the language switch on the sign-in page', () => {
  beforeEach(async () => {
    switchLanguage.mockReset();
    localStorage.clear();
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  it('records the preference before the language is applied', async () => {
    // What the stored preference said at the moment the language would be applied.
    // Everything that formats a figure, a date or a window label reads that key
    // rather than i18next, so a preference written after the switch renders one
    // pass behind: "1 an" sitting under an English heading.
    let atApply: string | null = 'never applied';
    switchLanguage.mockImplementation(async (lng, onLoaded) => {
      onLoaded?.();
      atApply = localStorage.getItem(PREF_LANG_KEY);
      await i18n.changeLanguage(lng);
      return true;
    });
    mount();

    await act(async () => button('en').click());
    // A language is a fetch, so this settles a few ticks after the click rather
    // than inside it. Wait on the condition, not on a delay.
    await waitFor(() => expect(i18n.language).toBe('en'));

    expect(atApply).toBe('en');
    expect(localStorage.getItem(PREF_LANG_KEY)).toBe('en');
    expect(screen.queryByRole('alert')).toBeNull();

    await act(() => i18n.changeLanguage('fr'));
  });

  it('says so and stores nothing when the language cannot be fetched', async () => {
    switchLanguage.mockResolvedValue(false);
    mount();

    await act(async () => button('en').click());

    // The screen stays in the language it was in, and says why in that language.
    expect(i18n.language).toBe('fr');
    expect(localStorage.getItem(PREF_LANG_KEY)).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe(i18n.t('common:language.switchFailed'));
    expect(button('fr').getAttribute('aria-pressed')).toBe('true');
  });

  it('clears the warning when a later switch works', async () => {
    switchLanguage.mockResolvedValue(false);
    mount();
    await act(async () => button('en').click());
    expect(screen.getByRole('alert')).toBeTruthy();

    switchLanguage.mockImplementation(async (lng, onLoaded) => {
      onLoaded?.();
      await i18n.changeLanguage(lng);
      return true;
    });
    await act(async () => button('en').click());
    await waitFor(() => expect(localStorage.getItem(PREF_LANG_KEY)).toBe('en'));

    expect(screen.queryByRole('alert')).toBeNull();

    await act(() => i18n.changeLanguage('fr'));
  });
});
