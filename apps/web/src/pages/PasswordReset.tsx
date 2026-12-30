import { clsx } from 'clsx';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ApiError, api } from '../lib/api';
import { Button, TextField } from '../components/ui';
import { PasswordRule } from '../components/PasswordRule';
import { PASSWORD_MIN_LENGTH } from '@badlen/shared';

/** Shared centered shell for the secondary auth screens (no brand split panel). */
// The shell the password routes and the address confirmation share, so its `main`
// landmark covers them. Like the sign-in screen, these pages sit outside AppLayout and
// therefore had no main landmark and no region containing their nodes.
export function AuthCard({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className="grid min-h-screen place-items-center px-6 py-12">
      <div className={clsx('w-full animate-rise', wide ? 'max-w-2xl' : 'max-w-sm')}>
        <div className="mb-8 flex items-center gap-2">
          <img src="/brand-mark.svg" alt="" className="h-7 w-7 shrink-0" />
          <span className="font-display text-2xl font-semibold tracking-tight">Badlen</span>
        </div>
        {children}
      </div>
    </main>
  );
}

/** Step 1: request a reset link by email or username. */
export function ForgotPassword() {
  const { t } = useTranslation('auth');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const identifier = String(new FormData(e.currentTarget).get('identifier'));
    try {
      await api.post('/auth/forgot-password', { identifier });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common:actionError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard>
      <h1 className="font-display text-2xl tracking-tight">{t('forgot.title')}</h1>
      {done ? (
        <>
          <p role="status" className="mb-8 mt-2 text-sm text-ink-soft">
            {t('forgot.done')}
          </p>
          <Link to="/connexion" className="text-sm text-brand hover:underline">
            {t('forgot.back')}
          </Link>
        </>
      ) : (
        <>
          <p className="mb-8 mt-1 text-sm text-ink-soft">{t('forgot.subtitle')}</p>
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <TextField
              id="identifier"
              name="identifier"
              label={t('forgot.field')}
              required
              autoFocus
              autoComplete="username"
              spellCheck={false}
              autoCapitalize="none"
            />
            {error && (
              <p role="alert" className="text-sm text-negative">
                {error}
              </p>
            )}
            <Button type="submit" busy={busy} className="mt-2 w-full">
              {t('forgot.submit')}
            </Button>
          </form>
          <Link to="/connexion" className="mt-6 block text-sm text-ink-soft hover:text-ink">
            {t('forgot.back')}
          </Link>
        </>
      )}
    </AuthCard>
  );
}

/** Step 2: set a new password using the token from the reset link. */
export function ResetPassword() {
  const { t } = useTranslation('auth');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only so the note under the field can read what is being typed. The field stays
  // uncontrolled and the submit still reads the form. This screen holds a token and no
  // identity, so the note here can only recognise the product's name and the year.
  const [typed, setTyped] = useState('');

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    const password = String(form.get('password'));
    const confirm = String(form.get('confirm'));
    if (password !== confirm) {
      setError(t('reset.mismatch'));
      return;
    }
    setBusy(true);
    try {
      await api.post('/auth/reset-password', { token, password });
      setDone(true);
    } catch (err) {
      // A 410 is the link, and only the link: that one gets the local sentence, because
      // "ask for a new one" is the way out and the server has no idea there is a page to
      // go back to. Anything else the server refused is about the password in the box,
      // and it already says which part of it is the problem. Showing "this link has
      // expired" over the top of that sends the reader to fix the wrong thing.
      const isLink = err instanceof ApiError && err.status === 410;
      if (isLink) setError(t('reset.invalid'));
      else setError(err instanceof ApiError ? err.message : t('common:actionError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard>
      <h1 className="font-display text-2xl tracking-tight">{t('reset.title')}</h1>
      {!token ? (
        <>
          <p className="mb-8 mt-2 text-sm text-negative">{t('reset.missingToken')}</p>
          <Link to="/mot-de-passe-oublie" className="text-sm text-brand hover:underline">
            {t('forgot.title')}
          </Link>
        </>
      ) : done ? (
        <>
          <p role="status" className="mb-8 mt-2 text-sm text-ink-soft">
            {t('reset.done')}
          </p>
          <Link
            to="/connexion"
            className="block w-full rounded-[var(--radius-sm)] bg-brand px-4 py-2.5 text-center text-sm font-medium text-paper transition-[filter] hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {t('reset.toLogin')}
          </Link>
        </>
      ) : (
        <>
          <p className="mb-8 mt-1 text-sm text-ink-soft">{t('reset.subtitle')}</p>
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <div>
              <TextField
                id="password"
                name="password"
                type="password"
                label={t('reset.password')}
                required
                autoFocus
                minLength={PASSWORD_MIN_LENGTH}
                aria-describedby="password-rule"
                autoComplete="new-password"
                onChange={(e) => setTyped(e.target.value)}
              />
              <PasswordRule id="password-rule" password={typed} />
            </div>
            <TextField
              id="confirm"
              name="confirm"
              type="password"
              label={t('reset.confirm')}
              required
              minLength={PASSWORD_MIN_LENGTH}
              autoComplete="new-password"
            />
            {error && (
              <p role="alert" className="text-sm text-negative">
                {error}
              </p>
            )}
            <Button type="submit" busy={busy} className="mt-2 w-full">
              {t('reset.submit')}
            </Button>
          </form>
          <Link to="/connexion" className="mt-6 block text-sm text-ink-soft hover:text-ink">
            {t('forgot.back')}
          </Link>
        </>
      )}
    </AuthCard>
  );
}

/**
 * The link mailed to a new address. A button rather than a request on load: whoever opens
 * the link decides, not a mail scanner fetching it ahead of them.
 */
export function ConfirmEmail() {
  const { t } = useTranslation('auth');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dead, setDead] = useState(false);

  async function onConfirm() {
    setBusy(true);
    setError(null);
    try {
      await api.post('/auth/confirm-email', { token });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) setDead(true);
      else setError(err instanceof ApiError ? err.message : t('common:actionError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard>
      <h1 className="font-display text-2xl tracking-tight">{t('confirmEmail.title')}</h1>
      {!token || dead ? (
        // A dead link is pressed for nothing a second time; the way out is a new one.
        <>
          <p role="alert" className="mb-8 mt-2 text-sm text-negative">
            {t(dead ? 'confirmEmail.invalid' : 'confirmEmail.missingToken')}
          </p>
          <Link to="/reglages" className="text-sm text-brand hover:underline">
            {t('confirmEmail.toSettings')}
          </Link>
        </>
      ) : done ? (
        <>
          <p role="status" className="mb-8 mt-2 text-sm text-ink-soft">
            {t('confirmEmail.done')}
          </p>
          <Link to="/" className="text-sm text-brand hover:underline">
            {t('confirmEmail.toApp')}
          </Link>
        </>
      ) : (
        <>
          <p className="mb-8 mt-1 text-sm text-ink-soft">{t('confirmEmail.subtitle')}</p>
          {error && (
            <p role="alert" className="mb-4 text-sm text-negative">
              {error}
            </p>
          )}
          <Button onClick={onConfirm} busy={busy} className="w-full">
            {t('confirmEmail.submit')}
          </Button>
        </>
      )}
    </AuthCard>
  );
}
