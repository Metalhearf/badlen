import { useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PASSWORD_MIN_LENGTH } from '@badlen/shared';
import { TextField } from '../../components/ui';
import { PasswordRule } from '../../components/PasswordRule';

/**
 * What the reader types to be let in, whether they already have an account or not.
 *
 * The fields stay uncontrolled, the submit reads the form, not React, except for the
 * copy kept below, which exists so the note under the password field can say "« ada » se
 * devine" while the name is still being typed.
 */
export function CredentialsFields({ mode }: { mode: 'login' | 'register' }) {
  const { t } = useTranslation('auth');
  const [typed, setTyped] = useState({ email: '', username: '', password: '' });
  const noteOn = (field: 'email' | 'username' | 'password') => (e: { target: { value: string } }) =>
    setTyped((was) => ({ ...was, [field]: e.target.value }));

  return (
    <>
      {mode === 'register' && (
        <>
          <TextField
            id="email"
            name="email"
            type="email"
            label={t('field.email')}
            required
            autoFocus
            autoComplete="email"
            spellCheck={false}
            autoCapitalize="none"
            onChange={noteOn('email')}
          />
          <TextField
            id="username"
            name="username"
            label={t('field.username')}
            required
            autoComplete="username"
            spellCheck={false}
            autoCapitalize="none"
            onChange={noteOn('username')}
          />
        </>
      )}
      {mode === 'login' && (
        <TextField
          id="identifier"
          name="identifier"
          label={t('field.identifier')}
          required
          autoFocus
          autoComplete="username"
          spellCheck={false}
          autoCapitalize="none"
        />
      )}
      <div>
        <TextField
          id="password"
          name="password"
          type="password"
          label={t('field.password')}
          required
          // Enforce the length policy only on sign-up. Login must accept any
          // existing password (shorter legacy passwords, the demo account, ...).
          minLength={mode === 'register' ? PASSWORD_MIN_LENGTH : undefined}
          aria-describedby={mode === 'register' ? 'password-rule' : undefined}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          onChange={mode === 'register' ? noteOn('password') : undefined}
        />
        {mode === 'register' && (
          <PasswordRule
            id="password-rule"
            password={typed.password}
            owner={{ email: typed.email, username: typed.username }}
          />
        )}
      </div>
      {mode === 'login' && (
        <div className="flex items-center justify-between gap-3 text-sm">
          <label className="flex items-center gap-2 text-ink-soft">
            <input
              type="checkbox"
              name="rememberMe"
              defaultChecked
              className="h-4 w-4 accent-[var(--brand)]"
            />
            {t('rememberMe')}
          </label>
          <Link
            to="/mot-de-passe-oublie"
            className="inline-flex items-center text-brand hover:underline pointer-coarse:min-h-9"
          >
            {t('forgot.link')}
          </Link>
        </div>
      )}
    </>
  );
}
