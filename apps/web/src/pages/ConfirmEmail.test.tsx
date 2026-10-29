import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../i18n';
import { ApiError } from '../lib/api';

const { post } = await import('../test/doubles/api');
const { ConfirmEmail } = await import('./PasswordReset');

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <ConfirmEmail />
    </MemoryRouter>,
  );

const press = async () => {
  await act(async () => {
    screen.getByRole('button', { name: i18n.t('auth:confirmEmail.submit') }).click();
  });
};

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  post.mockReset();
});

describe('the link mailed to a new address', () => {
  it('sends nothing until the button is pressed, then the token, and says it is done', async () => {
    open('/confirmer-adresse?token=abc');
    expect(post).not.toHaveBeenCalled();
    await press();
    expect(post).toHaveBeenCalledWith('/auth/confirm-email', { token: 'abc' });
    expect(screen.getByRole('status').textContent).toBe(i18n.t('auth:confirmEmail.done'));
  });

  it('tells a dead link apart from any other refusal', async () => {
    post.mockRejectedValueOnce(new ApiError(410, 'Lien de confirmation invalide ou expiré'));
    open('/confirmer-adresse?token=abc');
    await press();
    expect(screen.getByRole('alert').textContent).toBe(i18n.t('auth:confirmEmail.invalid'));
    // B9: nothing left to press, and the way to a new link.
    expect(screen.queryByRole('button')).toBe(null);
    expect(
      screen
        .getByRole('link', { name: i18n.t('auth:confirmEmail.toSettings') })
        .getAttribute('href'),
    ).toBe('/reglages');
  });

  it('says so when the link lost its token', () => {
    open('/confirmer-adresse');
    expect(screen.getByText(i18n.t('auth:confirmEmail.missingToken'))).toBeTruthy();
    expect(screen.queryByRole('button')).toBe(null);
  });
});
