import { useState, useEffect, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { ApiError, api } from '../lib/api';
import { Button, TextField } from '../components/ui';

export function Login() {
  const { login, register } = useAuth();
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
  useEffect(() => {
    api
      .get<{ registrationEnabled: boolean }>('/auth/config')
      .then((c) => setCanRegister(c.registrationEnabled))
      .catch(() => setCanRegister(false));
  }, []);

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
        setError(pending ? 'Code invalide, réessayez.' : null);
        setPending({ identifier, password });
        return;
      }
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Une erreur est survenue');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen grid-cols-2 max-md:grid-cols-1">
      {/* Editorial brand panel */}
      <div className="bg-grain relative hidden flex-col justify-between border-r border-line bg-surface p-12 md:flex">
        <div className="flex items-baseline gap-2">
          <span className="font-display text-3xl font-semibold tracking-tight">Badlen</span>
          <span className="h-2 w-2 rounded-full bg-brand" />
        </div>
        <div className="max-w-md">
          <h1 className="font-display text-5xl leading-[1.05] tracking-tight">
            Votre patrimoine, <span className="text-brand">clair</span> et à jour.
          </h1>
          <p className="mt-5 text-ink-soft">
            Comptes, livrets, ETF, crypto. Réunis dans un tableau de bord sobre, chiffré, que vous
            hébergez vous-même.
          </p>
        </div>
        <p className="text-xs text-ink-faint">
          Auto-hébergé · Open source · Vos données restent chez vous
        </p>
      </div>

      {/* Form panel */}
      <div className="grid place-items-center px-6 py-12">
        <div className="w-full max-w-sm animate-rise">
          <h2 className="font-display text-2xl tracking-tight">
            {pending
              ? 'Vérification en deux étapes'
              : mode === 'login'
                ? 'Connexion'
                : 'Créer un compte'}
          </h2>
          <p className="mb-8 mt-1 text-sm text-ink-soft">
            {pending
              ? useRecovery
                ? 'Saisissez un de vos codes de récupération à usage unique.'
                : 'Saisissez le code à 6 chiffres de votre application d’authentification.'
              : mode === 'login'
                ? 'Accédez à votre patrimoine.'
                : 'Un compte pour vous, vos données isolées.'}
          </p>

          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            {pending && !useRecovery && (
              <TextField
                id="code"
                name="code"
                label="Code d'authentification"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                required
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              />
            )}
            {pending && useRecovery && (
              <TextField
                id="recovery-code"
                name="recoveryCode"
                label="Code de récupération"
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
                  label="Email"
                  required
                  autoComplete="email"
                />
                <TextField id="username" name="username" label="Nom d'utilisateur" required />
              </>
            )}
            {!pending && mode === 'login' && (
              <TextField
                id="identifier"
                name="identifier"
                label="Email ou nom d'utilisateur"
                required
                autoComplete="username"
              />
            )}
            {!pending && (
              <TextField
                id="password"
                name="password"
                type="password"
                label="Mot de passe"
                required
                minLength={10}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
            )}

            {!pending && mode === 'login' && (
              <label className="flex items-center gap-2 text-sm text-ink-soft">
                <input
                  type="checkbox"
                  name="rememberMe"
                  defaultChecked
                  className="h-4 w-4 accent-[var(--brand)]"
                />
                Se souvenir de moi
              </label>
            )}

            {error && <p className="text-sm text-negative">{error}</p>}

            <Button type="submit" disabled={busy} className="mt-2 w-full">
              {busy
                ? '…'
                : pending
                  ? 'Vérifier'
                  : mode === 'login'
                    ? 'Se connecter'
                    : 'Créer le compte'}
            </Button>
          </form>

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
                  {useRecovery
                    ? 'Utiliser un code d’authentification'
                    : 'Utiliser un code de récupération'}
                </span>
              </button>
              <button
                type="button"
                onClick={resetToStart}
                className="text-left text-sm text-ink-soft hover:text-ink"
              >
                <span className="text-brand">Revenir à la connexion</span>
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
                    Pas encore de compte ? <span className="text-brand">Créer un compte</span>
                  </>
                ) : (
                  <>
                    Déjà inscrit ? <span className="text-brand">Se connecter</span>
                  </>
                )}
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
}
