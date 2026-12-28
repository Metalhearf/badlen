import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const login = vi.fn();
const register = vi.fn();

const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ login, register }));
const { get, patch } = await import('../test/doubles/api');
const { Login } = await import('./Login');
const { clearPreferences } = await import('../lib/preferences');

function mount(state: unknown) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[{ pathname: '/connexion', state }]}>
        <Routes>
          <Route path="/connexion" element={<Login />} />
          <Route path="/" element={<p>tableau de bord</p>} />
          <Route path="/budget" element={<p>page du budget</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function typeInto(input: HTMLElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function signIn() {
  typeInto(await screen.findByLabelText(i18n.t('auth:field.identifier')), 'ada');
  typeInto(screen.getByLabelText(i18n.t('auth:field.password')), 'un-mot-de-passe');
  await act(async () => document.querySelector('form')!.requestSubmit());
}

beforeEach(async () => {
  login.mockReset().mockResolvedValue({ totpRequired: false });
  register.mockReset().mockResolvedValue(undefined);
  get.mockReset().mockResolvedValue({ registrationEnabled: true });
  patch.mockReset().mockResolvedValue({});
  await act(() => i18n.changeLanguage('fr'));
});

afterEach(() => {
  cleanup();
  clearPreferences();
});

/** Audit finding: a sign-in always landed on the dashboard, even after a session expiry. */
describe('after signing in', () => {
  it('returns to the page that was asked for', async () => {
    mount({ from: '/budget' });
    await signIn();
    expect(await screen.findByText('page du budget')).toBeTruthy();
  });

  it('lands on the dashboard when no page was asked for', async () => {
    mount(null);
    await signIn();
    expect(await screen.findByText('tableau de bord')).toBeTruthy();
  });

  it('lands on the dashboard rather than leave the app for an address in the state', async () => {
    mount({ from: '//evil.example' });
    await signIn();
    expect(await screen.findByText('tableau de bord')).toBeTruthy();
  });
});

/** Audit finding: an English browser got the sign-in screens in French. */
describe('registering', () => {
  it('keeps the language the screens were shown in as the account language', async () => {
    Object.defineProperty(navigator, 'languages', { value: ['en-GB'], configurable: true });
    try {
      mount(null);
      await act(async () => {
        (
          await screen.findByRole('button', {
            name: new RegExp(i18n.t('auth:switch.toRegisterAction')),
          })
        ).click();
      });
      typeInto(screen.getByLabelText(i18n.t('auth:field.email')), 'ada@exemple.fr');
      typeInto(screen.getByLabelText(i18n.t('auth:field.username')), 'ada');
      typeInto(screen.getByLabelText(i18n.t('auth:field.password')), 'un-mot-de-passe-solide');
      await act(async () => document.querySelector('form')!.requestSubmit());
      expect(patch).toHaveBeenCalledWith('/auth/me/preferences', { lang: 'en' });
    } finally {
      Object.defineProperty(navigator, 'languages', { value: ['fr-FR', 'fr'], configurable: true });
    }
  });
});
