import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../i18n';

const { ForgotPassword } = await import('./PasswordReset');

afterEach(cleanup);

describe('the forgotten-password form', () => {
  it('keeps a phone keyboard from capitalising the identifier, as the sign-in form does', () => {
    render(
      <MemoryRouter>
        <ForgotPassword />
      </MemoryRouter>,
    );
    const field = screen.getByLabelText(i18n.t('auth:forgot.field'));
    expect(field.getAttribute('autocapitalize')).toBe('none');
    expect(field.getAttribute('spellcheck')).toBe('false');
  });
});
