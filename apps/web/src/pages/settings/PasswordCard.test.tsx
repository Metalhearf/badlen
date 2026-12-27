import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const { get, post, ApiError } = await import('../../test/doubles/api');
const { stubSession } = await import('../../test/doubles/auth');
stubSession(() => ({ user: { username: 'ada', isDemo: false } }));
const { PasswordCard } = await import('./PasswordCard');

const NEW = 'une phrase de passe assez longue';

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <PasswordCard />
    </QueryClientProvider>,
  );
}

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const submitButton = () => screen.getByRole('button', { name: 'Changer le mot de passe' });

function fill(current: string, next: string, confirm = next) {
  fireEvent.change(field('Mot de passe actuel'), { target: { value: current } });
  fireEvent.change(field('Nouveau mot de passe'), { target: { value: next } });
  fireEvent.change(field('Confirmer'), { target: { value: confirm } });
}

/** The reading of the error a field points at, which is what a screen reader says with it. */
const describedBy = (el: HTMLElement) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('changing the password', () => {
  // A form, so Enter in any box sends it and a password manager sees a password change.
  it('is sent by Enter from any of its boxes', async () => {
    mount();
    fill('ancien mot de passe', NEW);
    const form = field('Confirmer').form;
    expect(form).not.toBeNull();
    await act(async () => form!.requestSubmit());
    expect(post).toHaveBeenCalledWith('/auth/password', {
      currentPassword: 'ancien mot de passe',
      newPassword: NEW,
    });
  });

  it('keeps its button lit and says what is missing instead', async () => {
    mount();
    expect(submitButton().hasAttribute('disabled')).toBe(false);
    fill('ancien mot de passe', 'court');
    await act(async () => submitButton().click());
    expect(post).not.toHaveBeenCalled();
    const next = field('Nouveau mot de passe');
    expect(next.getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(next)).toContain('Au moins 12 caractères.');
    expect(document.activeElement).toBe(next);
  });

  it('says a wrong current password under that box, and puts the focus on it', async () => {
    post.mockRejectedValueOnce(new ApiError(401, 'Mot de passe actuel incorrect.'));
    mount();
    fill('pas le bon', NEW);
    submitButton().focus();
    await act(async () => submitButton().click());
    const current = field('Mot de passe actuel');
    expect(current.getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(current)).toContain('Mot de passe actuel incorrect.');
    expect(document.activeElement).toBe(current);
  });

  // `disabled` on the pressed button sent the focus to the body, and "…" said nothing.
  it('keeps its name and the focus while the change is on the wire', async () => {
    post.mockReturnValueOnce(new Promise(() => {}));
    mount();
    fill('ancien mot de passe', NEW);
    submitButton().focus();
    await act(async () => submitButton().click());
    const button = submitButton();
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
    await act(async () => button.click());
    expect(post).toHaveBeenCalledTimes(1);
  });
});

// Security audit of 26 December 2026, low finding: a stolen session that knew the password
// could change it, and so lock the owner out, without the second factor.
describe('changing the password on an account with a second factor', () => {
  it('asks for the code, sends nothing without it, and sends it with the new password', async () => {
    get.mockResolvedValue({ enabled: true, recoveryCodesLeft: 8 });
    mount();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    fill('ancien mot de passe', NEW);

    await act(async () => submitButton().click());
    expect(post).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/code/i, { selector: 'input' }), {
      target: { value: '123456' },
    });
    await act(async () => submitButton().click());
    expect(post).toHaveBeenCalledWith('/auth/password', {
      currentPassword: 'ancien mot de passe',
      newPassword: NEW,
      code: '123456',
    });
  });
});
