import { afterEach, beforeAll, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../i18n';

const { post } = await import('../test/doubles/api');
const { ForgotPassword, ResetPassword } = await import('./PasswordReset');

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  post.mockReset();
});

const submit = async () => {
  await act(async () => document.querySelector('form')!.requestSubmit());
};

// The form and its focused button are gone once it succeeds, so the outcome is announced.
it('announces that the reset link has been sent', async () => {
  render(
    <MemoryRouter>
      <ForgotPassword />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText(i18n.t('auth:forgot.field')), {
    target: { value: 'lecteur' },
  });
  await submit();
  expect(screen.getByRole('status').textContent).toBe(i18n.t('auth:forgot.done'));
});

it('announces that the password has been changed', async () => {
  render(
    <MemoryRouter initialEntries={['/reinitialiser?token=abc']}>
      <ResetPassword />
    </MemoryRouter>,
  );
  for (const label of ['auth:reset.password', 'auth:reset.confirm'])
    fireEvent.change(screen.getByLabelText(i18n.t(label)), {
      target: { value: 'une phrase de passe assez longue' },
    });
  await submit();
  expect(screen.getByRole('status').textContent).toBe(i18n.t('auth:reset.done'));
});
