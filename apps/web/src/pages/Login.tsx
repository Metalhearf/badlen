import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';
import { ApiError } from '../lib/api';
import { Button, Refusal } from '../components/ui';
import { useRefusalFocus } from '../lib/useRefusalFocus';
import { useAuthConfig } from './login/authConfig';
import { BrandPanel } from './login/BrandPanel';
import { LanguageSwitch } from './login/LanguageSwitch';
import { CredentialsFields } from './login/CredentialsFields';
import { SecondFactorFields, SecondFactorLinks } from './login/SecondFactorFields';
import { ConfigUnreachableNotice, SessionExpiredNotice } from './login/Notices';
import { DemoEntry } from './login/DemoEntry';
import { ModeSwitch } from './login/ModeSwitch';

/**
 * The second step of a sign-in, held while the reader proves their second factor: the
 * credentials that were accepted, the choice made on the first step, and whichever of
 * the two codes is being typed.
 */
interface Challenge {
  identifier: string;
  password: string;
  remember: boolean;
  code: string;
  recovery: string;
  useRecovery: boolean;
}

export function Login() {
  const { t } = useTranslation('auth');
  const { user, sessionExpired, login, register, demoLogin } = useAuth();
  const navigate = useNavigate();
  const config = useAuthConfig();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [form, refused] = useRefusalFocus();

  const onChallenge = <K extends keyof Challenge>(field: K, value: Challenge[K]) =>
    setChallenge((was) => (was ? { ...was, [field]: value } : was));

  async function onDemo() {
    setError(null);
    setBusy(true);
    try {
      await demoLogin();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common:actionError'));
    } finally {
      setBusy(false);
    }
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

      const identifier = challenge?.identifier ?? String(form.get('identifier'));
      const password = challenge?.password ?? String(form.get('password'));
      // Read the checkbox on the first step, then reuse the choice on the 2FA step.
      const remember = challenge?.remember ?? form.get('rememberMe') === 'on';
      const result = await login(
        identifier,
        password,
        challenge && !challenge.useRecovery ? challenge.code : undefined,
        challenge?.useRecovery ? challenge.recovery.trim() : undefined,
        remember,
      );
      if (result.totpRequired) {
        // Move to the code step. If we were already on it, the code was wrong.
        setError(challenge ? t(result.codeSpent ? 'error.codeSpent' : 'error.invalidCode') : null);
        setChallenge(
          (was) =>
            was ?? { identifier, password, remember, code: '', recovery: '', useRecovery: false },
        );
        return;
      }
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common:actionError'));
      refused();
    } finally {
      setBusy(false);
    }
  }

  // A reader who is already signed in does not always arrive here on purpose:
  // ProtectedRoute rewrites the URL to /connexion the moment the boot-time /auth/me fails.
  // Rendering the form regardless leaves the sign-in screen outliving that failure, with
  // /auth/me answering 200 behind it and no exit but signing in again.
  if (user) return <Navigate to="/" replace />;

  return (
    // `main` rather than a div: the sign-in screen sits outside AppLayout, so it
    // had no main landmark at all and every node on it fell outside any region.
    // The whole screen is the page's content here, there is no shell around it.
    <main className="grid min-h-screen grid-cols-2 max-md:grid-cols-1">
      <BrandPanel />

      {/* Form panel */}
      <div className="relative grid place-items-center px-6 py-12">
        <LanguageSwitch />
        <div className="w-full max-w-sm animate-rise">
          {/* Wordmark for mobile, where the brand panel is hidden. */}
          <div className="mb-8 flex items-center gap-2 md:hidden">
            <img src="/brand-mark.svg" alt="" className="h-7 w-7 shrink-0" />
            <span className="font-display text-2xl font-semibold tracking-tight">Badlen</span>
          </div>
          <h2 className="font-display text-2xl tracking-tight">
            {challenge
              ? t('title.twoFactor')
              : mode === 'login'
                ? t('title.login')
                : t('title.register')}
          </h2>
          <p className="mb-8 mt-1 text-sm text-ink-soft">
            {challenge
              ? challenge.useRecovery
                ? t('subtitle.recovery')
                : t('subtitle.totp')
              : mode === 'login'
                ? t('subtitle.login')
                : t('subtitle.register')}
          </p>

          {sessionExpired && !challenge && <SessionExpiredNotice />}

          {config.failed && (
            <ConfigUnreachableNotice retrying={config.retrying} onRetry={config.retry} />
          )}

          <form ref={form} onSubmit={onSubmit} className="flex flex-col gap-4">
            {challenge ? (
              <SecondFactorFields
                useRecovery={challenge.useRecovery}
                code={challenge.code}
                recovery={challenge.recovery}
                onCode={(value) => onChallenge('code', value)}
                onRecovery={(value) => onChallenge('recovery', value)}
              />
            ) : (
              <CredentialsFields mode={mode} />
            )}

            {error && <Refusal>{error}</Refusal>}

            <Button type="submit" busy={busy} className="mt-2 w-full">
              {challenge
                ? t('button.verify')
                : mode === 'login'
                  ? t('button.login')
                  : t('button.createAccount')}
            </Button>
          </form>

          {!challenge && mode === 'login' && config.demoAvailable && (
            <DemoEntry disabled={busy} onClick={onDemo} />
          )}

          {challenge ? (
            <SecondFactorLinks
              useRecovery={challenge.useRecovery}
              onToggle={() => {
                onChallenge('useRecovery', !challenge.useRecovery);
                setError(null);
              }}
              onBack={() => {
                setChallenge(null);
                setError(null);
              }}
            />
          ) : (
            (config.registrationEnabled || mode === 'register') && (
              <ModeSwitch
                mode={mode}
                onSwitch={() => {
                  setMode((m) => (m === 'login' ? 'register' : 'login'));
                  setError(null);
                }}
              />
            )
          )}
        </div>
      </div>
    </main>
  );
}
