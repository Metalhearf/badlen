import { useState, useCallback, useEffect, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';
import { ApiError, api } from '../lib/api';
import { Button, Chip, CodeField, TextField, Spinner } from '../components/ui';
import { PasswordRule } from '../components/PasswordRule';
import { PASSWORD_MIN_LENGTH } from '@badlen/shared';
import { PREF_LANG_KEY } from '../lib/prefs';
import { writeStored } from '../lib/storage';
import i18n, { switchLanguage } from '../i18n';

export function Login() {
  const { t } = useTranslation('auth');
  const { user, sessionExpired, login, register, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Second step of login: hold the credentials while the user types their 2FA code.
  const [pending, setPending] = useState<{ identifier: string; password: string } | null>(null);
  const [code, setCode] = useState('');
  // On the code step the user can switch to a one-time recovery code instead.
  const [useRecovery, setUseRecovery] = useState(false);
  const [recovery, setRecovery] = useState('');
  const [remember, setRemember] = useState(true);
  // Whether public sign-up is open (self-host toggle); hides the register link if not.
  const [canRegister, setCanRegister] = useState(true);
  // Whether a read-only demo account is seeded; shows a one-click "try the demo" button.
  const [demoAvailable, setDemoAvailable] = useState(false);
  // The two flags above never got their answer. They then hold their closed value and
  // the screen quietly offers less than the instance does: no register link, no demo
  // button, and not a word saying why -- which is a reader clicking on nothing and
  // concluding the page is broken. So the failure is said out loud and can be retried.
  const [configFailed, setConfigFailed] = useState(false);
  const [configRetrying, setConfigRetrying] = useState(false);
  // The other language is a chunk to fetch, so the switch above the form can fail.
  const [langError, setLangError] = useState(false);
  // Sign-up only, and only so the note under the password field can say "« ada » se
  // devine" while it is still being typed. The three fields stay uncontrolled — the
  // submit reads the form, not this — and these are a copy kept for the note alone.
  const [typed, setTyped] = useState({ email: '', username: '', password: '' });
  const noteOn = (field: 'email' | 'username' | 'password') => (e: { target: { value: string } }) =>
    setTyped((was) => ({ ...was, [field]: e.target.value }));
  const loadConfig = useCallback(async () => {
    setConfigRetrying(true);
    try {
      const c = await api.get<{ registrationEnabled: boolean; demoAvailable: boolean }>(
        '/auth/config',
      );
      setCanRegister(c.registrationEnabled);
      setDemoAvailable(c.demoAvailable);
      setConfigFailed(false);
    } catch {
      // Still closed rather than open: a register form the instance refuses, or a demo
      // button for an account nobody seeded, both end on a refusal the reader can do
      // nothing about. What the notice below adds is saying so.
      setCanRegister(false);
      setDemoAvailable(false);
      setConfigFailed(true);
    } finally {
      setConfigRetrying(false);
    }
  }, []);
  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  async function onDemo() {
    setError(null);
    setBusy(true);
    try {
      await demoLogin();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  const curLang = i18n.language?.startsWith('en') ? 'en' : 'fr';
  function changeLang(l: 'fr' | 'en') {
    setLangError(false);
    // The strings for `l` are fetched before anything is written down: the stored
    // preference has to name a language the app was actually able to show, or the
    // next reload starts by failing again. It is written as they land and before
    // they are applied, because the figures on screen read that key and not i18next.
    void switchLanguage(l, () => void writeStored(PREF_LANG_KEY, l)).then((ok) =>
      setLangError(!ok),
    );
  }

  function resetToStart() {
    setPending(null);
    setCode('');
    setRecovery('');
    setUseRecovery(false);
    setError(null);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const form = new FormData(e.currentTarget);
    try {
      if (mode === 'register') {
        await register(
          String(form.get('email')),
          String(form.get('username')),
          String(form.get('password')),
        );
        navigate('/', { replace: true });
        return;
      }

      const identifier = pending?.identifier ?? String(form.get('identifier'));
      const password = pending?.password ?? String(form.get('password'));
      // Read the checkbox on the first step, then reuse the choice on the 2FA step.
      const rememberMe = pending ? remember : form.get('rememberMe') === 'on';
      if (!pending) setRemember(rememberMe);
      const result = await login(
        identifier,
        password,
        pending && !useRecovery ? code : undefined,
        pending && useRecovery ? recovery.trim() : undefined,
        rememberMe,
      );
      if (result.totpRequired) {
        // Move to the code step. If we were already on it, the code was wrong.
        setError(pending ? t('error.invalidCode') : null);
        setPending({ identifier, password });
        return;
      }
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  // A reader who is already signed in has no business on this screen, and they do not
  // always arrive here on purpose: ProtectedRoute rewrites the URL to /connexion the
  // moment the boot-time /auth/me fails. Rendering the form whatever the API answers
  // afterwards leaves the sign-in screen outliving the failure that produced it, with
  // /auth/me answering 200 behind it and no exit but signing in again — password and
  // 2FA code.
  if (user) return <Navigate to="/" replace />;

  return (
    // `main` rather than a div: the sign-in screen sits outside AppLayout, so it
    // had no main landmark at all and every node on it fell outside any region.
    // The whole screen is the page's content here, there is no shell around it.
    <main className="grid min-h-screen grid-cols-2 max-md:grid-cols-1">
      {/* Editorial brand panel */}
      <div className="bg-grain relative hidden flex-col justify-between border-r border-line bg-surface p-12 md:flex">
        <div className="flex items-baseline gap-2">
          <span className="font-display text-3xl font-semibold tracking-tight">Badlen</span>
          <span className="h-2 w-2 rounded-full bg-brand" />
        </div>
        <div className="max-w-md">
          <h1 className="font-display text-5xl leading-[1.05] tracking-tight">
            {t('brand.headlinePre')} <span className="text-brand">{t('brand.headlineAccent')}</span>{' '}
            {t('brand.headlinePost')}
          </h1>
          <p className="mt-5 text-ink-soft">{t('brand.subtitle')}</p>
        </div>
        <p className="text-xs text-ink-faint">{t('brand.footer')}</p>
      </div>

      {/* Form panel */}
      <div className="relative grid place-items-center px-6 py-12">
        {/* Language switch, reachable before signing in. */}
        <div className="absolute right-4 top-4 flex flex-col items-end gap-1">
          {/* The framed group every view switch in the app is drawn in, chips and all:
              the seven windows over the wealth curve, the allocation ring's two
              readings, the appearance modes in Preferences. This pair was the last one
              still naming its choice with a `--brand` fill, on the first screen anyone
              sees. `Chip` in ui.tsx holds why the chosen one is a 1px box and not a
              fill, and `chipContrast.test.ts` measures it; `bg-surface` here is what
              puts these two on the ground those figures were measured against, since
              this panel is `--paper` and the rest of the app asks the same question
              from inside a card. Nothing else on the screen moves: the brand panel,
              its accent and the layout are this page's own. */}
          <div
            className="flex gap-1 rounded-[var(--radius-sm)] border border-line bg-surface p-0.5"
            role="group"
            aria-label={t('common:language.label')}
          >
            {(['fr', 'en'] as const).map((l) => (
              <Chip
                key={l}
                active={curLang === l}
                aria-pressed={curLang === l}
                onClick={() => changeLang(l)}
                className="uppercase"
              >
                {l}
              </Chip>
            ))}
          </div>
          {/* The other language would not come down. The screen stays in the one it is
              in, and says why, rather than leaving two buttons that do nothing. */}
          {langError && (
            <p role="alert" className="max-w-48 text-right text-xs text-negative">
              {t('common:language.switchFailed')}
            </p>
          )}
        </div>
        <div className="w-full max-w-sm animate-rise">
          {/* Wordmark for mobile, where the brand panel is hidden. */}
          <div className="mb-8 flex items-baseline gap-2 md:hidden">
            <span className="font-display text-2xl font-semibold tracking-tight">Badlen</span>
            <span className="h-1.5 w-1.5 rounded-full bg-brand" />
          </div>
          <h2 className="font-display text-2xl tracking-tight">
            {pending
              ? t('title.twoFactor')
              : mode === 'login'
                ? t('title.login')
                : t('title.register')}
          </h2>
          <p className="mb-8 mt-1 text-sm text-ink-soft">
            {pending
              ? useRecovery
                ? t('subtitle.recovery')
                : t('subtitle.totp')
              : mode === 'login'
                ? t('subtitle.login')
                : t('subtitle.register')}
          </p>

          {/* Why the reader is looking at this screen, when they did not ask to be.
              A session that dies mid-use used to end on a dashboard emptying itself,
              and a sign-in form is a bewildering thing to be handed with no reason
              given. Above the form rather than in its error slot: it is the state
              this page was entered in, not something the reader just did wrong. */}
          {sessionExpired && !pending && (
            <div
              role="status"
              className="mb-6 rounded-[var(--radius-sm)] border bg-surface-2 px-4 py-3"
            >
              <p className="text-sm font-medium text-ink">{t('sessionExpired.title')}</p>
              <p className="mt-1 text-sm text-ink-soft">{t('sessionExpired.message')}</p>
            </div>
          )}

          {/* The query that failed is the one deciding whether sign-up and the demo are
              offered, so swallowing it left a screen quietly missing two of its three
              ways in, with nothing to read and nothing to try. Above the form rather
              than in its error slot, for the same reason as the notice above: it is the
              state the server is in, not something the reader just did wrong. And
              signing in stays offered -- credentials that work are still worth a try,
              which this screen has no way of ruling out. */}
          {configFailed && (
            <div
              role="status"
              className="mb-6 rounded-[var(--radius-sm)] border bg-surface-2 px-4 py-3"
            >
              <p className="text-sm font-medium text-ink">{t('configFailed.title')}</p>
              <p className="mt-1 text-sm text-ink-soft">{t('configFailed.message')}</p>
              <button
                type="button"
                onClick={() => void loadConfig()}
                disabled={configRetrying}
                className="mt-2 text-sm text-brand hover:underline disabled:opacity-60"
              >
                {t('configFailed.retry')}
              </button>
            </div>
          )}

          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            {pending && !useRecovery && (
              <CodeField
                id="code"
                label={t('field.code')}
                required
                autoFocus
                value={code}
                onChange={setCode}
              />
            )}
            {pending && useRecovery && (
              <TextField
                id="recovery-code"
                // No `name`, and none on the code field above: Firefox keys its form
                // history on it and offers a dropdown of codes that are spent by
                // definition. Both fields are controlled and the form is submitted by
                // a handler that reads state, so the attribute carried no behaviour.
                // `autoComplete="one-time-code"` stays: it is the standard token, and
                // it is what lets a phone offer the code.
                label={t('field.recoveryCode')}
                autoComplete="one-time-code"
                spellCheck={false}
                required
                autoFocus
                placeholder="xxxx-xxxx"
                value={recovery}
                onChange={(e) => setRecovery(e.target.value)}
              />
            )}
            {!pending && mode === 'register' && (
              <>
                <TextField
                  id="email"
                  name="email"
                  type="email"
                  label={t('field.email')}
                  required
                  autoFocus
                  autoComplete="email"
                  onChange={noteOn('email')}
                />
                <TextField
                  id="username"
                  name="username"
                  label={t('field.username')}
                  required
                  onChange={noteOn('username')}
                />
              </>
            )}
            {!pending && mode === 'login' && (
              <TextField
                id="identifier"
                name="identifier"
                label={t('field.identifier')}
                required
                autoFocus
                autoComplete="username"
              />
            )}
            {!pending && (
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
            )}

            {!pending && mode === 'login' && (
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
                <Link to="/mot-de-passe-oublie" className="text-brand hover:underline">
                  {t('forgot.link')}
                </Link>
              </div>
            )}

            {error && (
              <p role="alert" className="text-sm text-negative">
                {error}
              </p>
            )}

            <Button type="submit" disabled={busy} className="mt-2 w-full">
              {busy && <Spinner />}
              {pending
                ? t('button.verify')
                : mode === 'login'
                  ? t('button.login')
                  : t('button.createAccount')}
            </Button>
          </form>

          {!pending && mode === 'login' && demoAvailable && (
            <div className="mt-4">
              <div className="mb-4 flex items-center gap-3 text-xs text-ink-faint">
                <span className="h-px flex-1 bg-line" />
                {t('demo.or')}
                <span className="h-px flex-1 bg-line" />
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={onDemo}
                disabled={busy}
                className="w-full"
              >
                {t('demo.cta')}
              </Button>
              <p className="mt-2 text-center text-xs text-ink-faint">{t('demo.hint')}</p>
            </div>
          )}

          {pending ? (
            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => {
                  setUseRecovery((v) => !v);
                  setError(null);
                }}
                className="text-left text-sm text-ink-soft hover:text-ink"
              >
                <span className="text-brand">
                  {useRecovery ? t('link.useTotp') : t('link.useRecovery')}
                </span>
              </button>
              <button
                type="button"
                onClick={resetToStart}
                className="text-left text-sm text-ink-soft hover:text-ink"
              >
                <span className="text-brand">{t('link.backToLogin')}</span>
              </button>
            </div>
          ) : (
            (canRegister || mode === 'register') && (
              <button
                onClick={() => {
                  setMode((m) => (m === 'login' ? 'register' : 'login'));
                  setError(null);
                }}
                className="mt-6 text-sm text-ink-soft hover:text-ink"
              >
                {mode === 'login' ? (
                  <>
                    {t('switch.toRegisterPrompt')}{' '}
                    <span className="text-brand">{t('switch.toRegisterAction')}</span>
                  </>
                ) : (
                  <>
                    {t('switch.toLoginPrompt')}{' '}
                    <span className="text-brand">{t('switch.toLoginAction')}</span>
                  </>
                )}
              </button>
            )
          )}
        </div>
      </div>
    </main>
  );
}
