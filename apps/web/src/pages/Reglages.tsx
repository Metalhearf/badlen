import { useState, type ChangeEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  TIME_WINDOWS,
  API_KEY_SCOPES,
  API_KEY_SCOPE_LABELS,
  type TimeWindow,
  type ApiKeyScope,
} from '@badlen/shared';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../auth/AuthProvider';
import { useTheme, type ThemeMode } from '../theme/ThemeProvider';
import { usePersistentState } from '../lib/usePersistentState';
import {
  PREF_WINDOW_KEY,
  PREF_DATE_KEY,
  PREF_LANG_KEY,
  formatDate,
  type DateFormat,
} from '../lib/prefs';
import { Button, Card, Chip, Select, TextField } from '../components/ui';
import { IconTrash } from '../components/icons';

interface TotpStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
}
interface RecoveryCodesResponse {
  recoveryCodes: string[];
}
interface TotpSetup {
  otpauthUrl: string;
  secret: string;
  qrDataUrl: string;
}

interface CredentialInfo {
  provider: string;
  label: string | null;
  hint: string | null;
  configured: boolean;
  updatedAt: string;
}

const PROVIDERS: { key: string; name: string; help: string }[] = [
  { key: 'claude', name: 'Clé API Claude', help: "Pour l'import IA de relevés (à venir)." },
  {
    key: 'moralis',
    name: 'Clé API Moralis',
    help: 'Active la détection des tokens ERC-20 sur vos adresses Ethereum.',
  },
  {
    key: 'coingecko',
    name: 'Clé CoinGecko (optionnel)',
    help: 'Augmente les limites de requêtes de prix crypto. Fonctionne sans clé.',
  },
  {
    key: 'openfigi',
    name: 'Clé OpenFIGI (optionnel)',
    help: "Augmente les limites de résolution d'ISIN. Fonctionne sans clé.",
  },
];

const TABS = [
  { key: 'compte', label: 'Compte' },
  { key: 'cles', label: 'Accès & clés' },
  { key: 'preferences', label: 'Préférences' },
  { key: 'securite', label: 'Sécurité' },
  { key: 'apropos', label: 'À propos' },
] as const;
type Tab = (typeof TABS)[number]['key'];

const WINDOW_LABELS: Record<TimeWindow, string> = {
  '24h': '24 heures',
  '7d': '7 jours',
  '1m': '1 mois',
  '3m': '3 mois',
  ytd: 'Depuis janvier',
  '1y': '1 an',
  all: 'Tout',
};

export function Reglages() {
  const [tab, setTab] = useState<Tab>('compte');

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">Réglages</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Votre compte, vos clés d'accès et vos préférences. Les clés sont chiffrées (AES-256-GCM)
          et ne quittent jamais votre serveur.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 self-start rounded-full border border-line bg-surface p-1">
        {TABS.map((t) => (
          <Chip key={t.key} active={t.key === tab} onClick={() => setTab(t.key)}>
            {t.label}
          </Chip>
        ))}
      </div>

      {tab === 'compte' && (
        <div className="flex flex-col gap-4">
          <ProfileCard />
          <PasswordCard />
          <DataCard />
        </div>
      )}
      {tab === 'cles' && <CredentialsTab />}
      {tab === 'preferences' && <PreferencesCard windowLabels={WINDOW_LABELS} />}
      {tab === 'securite' && <SecurityTab />}
      {tab === 'apropos' && <AboutCard />}
    </div>
  );
}

function ProfileCard() {
  const { user, refresh } = useAuth();
  const [username, setUsername] = useState(user?.username ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: () => api.patch('/auth/me', { username, email }),
    onSuccess: async () => {
      setErr(null);
      await refresh();
      setMsg('Profil mis à jour.');
    },
    onError: (e) => {
      setMsg(null);
      setErr(e instanceof ApiError ? e.message : 'Échec');
    },
  });

  const dirty = username !== user?.username || email !== user?.email;

  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">Profil</h3>
      <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
        <TextField id="p-username" label="Nom d'utilisateur" value={username} onChange={(e) => setUsername(e.target.value)} spellCheck={false} />
        <TextField id="p-email" label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} spellCheck={false} />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button onClick={() => mut.mutate()} disabled={!dirty || mut.isPending}>
          {mut.isPending ? '…' : 'Enregistrer'}
        </Button>
        {msg && <span className="text-sm text-positive">{msg}</span>}
        {err && <span className="text-sm text-negative">{err}</span>}
      </div>
    </Card>
  );
}

function PasswordCard() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: () => api.post('/auth/password', { currentPassword: current, newPassword: next }),
    onSuccess: () => {
      setErr(null);
      setCurrent('');
      setNext('');
      setConfirm('');
      setMsg('Mot de passe changé.');
    },
    onError: (e) => {
      setMsg(null);
      setErr(e instanceof ApiError ? e.message : 'Échec');
    },
  });

  const mismatch = confirm.length > 0 && next !== confirm;
  const canSubmit = current.length > 0 && next.length >= 10 && next === confirm && !mut.isPending;

  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">Mot de passe</h3>
      <div className="grid grid-cols-3 gap-4 max-sm:grid-cols-1">
        <TextField id="pw-cur" label="Mot de passe actuel" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        <TextField id="pw-new" label="Nouveau (10 car. min)" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        <TextField id="pw-cfm" label="Confirmer" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button onClick={() => mut.mutate()} disabled={!canSubmit}>
          {mut.isPending ? '…' : 'Changer le mot de passe'}
        </Button>
        {mismatch && <span className="text-sm text-negative">Les mots de passe ne correspondent pas.</span>}
        {msg && <span className="text-sm text-positive">{msg}</span>}
        {err && <span className="text-sm text-negative">{err}</span>}
      </div>
    </Card>
  );
}

function CredentialsTab() {
  const { data: creds } = useQuery({
    queryKey: ['credentials'],
    queryFn: () => api.get<CredentialInfo[]>('/credentials'),
  });
  return (
    <div className="flex flex-col gap-4">
      {PROVIDERS.map((p) => (
        <CredentialCard key={p.key} provider={p} current={creds?.find((c) => c.provider === p.key)} />
      ))}
      <ApiKeysCard />
    </div>
  );
}

interface ApiKeyInfo {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}
interface CreatedApiKey extends ApiKeyInfo {
  key: string;
}

function ApiKeysCard() {
  const qc = useQueryClient();
  const { data: keys } = useQuery({
    queryKey: ['api-keys'],
    queryFn: () => api.get<ApiKeyInfo[]>('/api-keys'),
  });

  // Creation form state.
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<ApiKeyScope[]>([]);
  const [expiresAt, setExpiresAt] = useState('');
  const [error, setError] = useState<string | null>(null);
  // The freshly minted raw key, shown once until dismissed.
  const [fresh, setFresh] = useState<CreatedApiKey | null>(null);
  const [copied, setCopied] = useState(false);

  const invalidate = () => qc.invalidateQueries({ queryKey: ['api-keys'] });

  const create = useMutation({
    mutationFn: () =>
      api.post<CreatedApiKey>('/api-keys', {
        name: name.trim(),
        scopes,
        ...(expiresAt ? { expiresAt: new Date(expiresAt).toISOString() } : {}),
      }),
    onSuccess: (k) => {
      setFresh(k);
      setCreating(false);
      setName('');
      setScopes([]);
      setExpiresAt('');
      setError(null);
      setCopied(false);
      void invalidate();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Échec de la création'),
  });

  const revoke = useMutation({
    mutationFn: (id: string) => api.del(`/api-keys/${id}`),
    onSuccess: () => void invalidate(),
  });

  function toggleScope(s: ApiKeyScope) {
    setScopes((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));
  }

  async function copyFresh() {
    if (!fresh) return;
    try {
      await navigator.clipboard.writeText(fresh.key);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const canCreate = name.trim().length > 0 && scopes.length > 0 && !create.isPending;

  return (
    <Card className="animate-rise">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg tracking-tight">Clés d'accès API</h3>
          <p className="mt-1 max-w-prose text-sm text-ink-soft">
            Des jetons personnels en lecture seule pour interroger vos données depuis un script, un
            notebook ou un assistant. Chaque clé porte des droits précis et se révoque à tout moment.
          </p>
        </div>
        {!creating && !fresh && (
          <Button onClick={() => setCreating(true)}>Nouvelle clé</Button>
        )}
      </div>

      <p className="mt-3 rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 py-2 text-xs text-ink-faint">
        Une clé est un secret statique équivalent à un mot de passe. En production, servez l'API en
        HTTPS : l'application écoute en clair sur localhost par défaut.
      </p>

      {/* Freshly created key: shown exactly once. */}
      {fresh && (
        <div className="mt-4 rounded-[var(--radius-sm)] border border-brand bg-brand-soft p-4">
          <p className="text-sm font-medium text-brand">
            Copiez cette clé maintenant. Elle ne sera plus jamais affichée.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <code className="flex-1 break-all rounded-[var(--radius-sm)] bg-surface px-3 py-2 font-mono text-sm">
              {fresh.key}
            </code>
            <Button onClick={copyFresh}>{copied ? 'Copié' : 'Copier'}</Button>
          </div>
          <div className="mt-3">
            <Button variant="ghost" onClick={() => setFresh(null)}>
              J'ai copié ma clé
            </Button>
          </div>
        </div>
      )}

      {/* Creation form. */}
      {creating && (
        <div className="mt-4 flex flex-col gap-4 border-t border-line pt-4">
          <TextField
            id="apikey-name"
            label="Nom de la clé"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex. Notebook analyse"
            spellCheck={false}
            autoComplete="off"
          />
          <div>
            <span className="mb-2 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              Droits (lecture seule)
            </span>
            <div className="flex flex-col gap-2">
              {API_KEY_SCOPES.map((s) => (
                <label
                  key={s}
                  className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-sm)] border border-line px-3 py-2 hover:bg-surface-2"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-[var(--color-brand)]"
                    checked={scopes.includes(s)}
                    onChange={() => toggleScope(s)}
                  />
                  <span>
                    <span className="block text-sm font-medium">
                      {API_KEY_SCOPE_LABELS[s].label}
                    </span>
                    <span className="block text-xs text-ink-faint">
                      {API_KEY_SCOPE_LABELS[s].help}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>
          <div className="sm:max-w-xs">
            <TextField
              id="apikey-expiry"
              label="Expiration (facultatif)"
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-3">
            <Button onClick={() => create.mutate()} disabled={!canCreate}>
              {create.isPending ? '…' : 'Créer la clé'}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setCreating(false);
                setError(null);
              }}
            >
              Annuler
            </Button>
            {error && <span className="text-sm text-negative">{error}</span>}
          </div>
        </div>
      )}

      {/* Existing keys. */}
      <div className="mt-4 border-t border-line pt-4">
        {keys && keys.length > 0 ? (
          <ul className="flex flex-col divide-y divide-line">
            {keys.map((k) => (
              <li key={k.id} className="flex items-start justify-between gap-3 py-3 first:pt-0">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {k.name}
                    <span className="ml-2 font-mono text-xs text-ink-faint">{k.prefix}…</span>
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {k.scopes.map((s) => (
                      <span
                        key={s}
                        className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-soft"
                      >
                        {API_KEY_SCOPE_LABELS[s as ApiKeyScope]?.label ?? s}
                      </span>
                    ))}
                  </div>
                  <p className="mt-1 text-xs text-ink-faint">
                    {k.lastUsedAt
                      ? `Dernière utilisation le ${formatDate(k.lastUsedAt)}`
                      : 'Jamais utilisée'}
                    {' · '}
                    {k.expiresAt ? `expire le ${formatDate(k.expiresAt)}` : "n'expire jamais"}
                  </p>
                </div>
                <button
                  onClick={() => revoke.mutate(k.id)}
                  disabled={revoke.isPending}
                  className="shrink-0 text-xs text-ink-faint hover:text-negative"
                >
                  Révoquer
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-faint">Aucune clé pour l'instant.</p>
        )}
      </div>
    </Card>
  );
}

function PreferencesCard({ windowLabels }: { windowLabels: Record<TimeWindow, string> }) {
  const { mode, setMode } = useTheme();
  const [win, setWin] = usePersistentState<TimeWindow>(PREF_WINDOW_KEY, '1y');
  const [dateFmt, setDateFmt] = usePersistentState<DateFormat>(PREF_DATE_KEY, 'locale');
  const [lang, setLang] = usePersistentState<string>(PREF_LANG_KEY, 'fr');
  const themeModes: { key: ThemeMode; label: string }[] = [
    { key: 'light', label: 'Clair' },
    { key: 'dark', label: 'Sombre' },
    { key: 'system', label: 'Système' },
  ];

  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">Préférences</h3>
      <div className="flex flex-col gap-6">
        <Pref label="Apparence" help="Thème clair, sombre, ou suivant votre système.">
          <div className="flex gap-1 rounded-full border border-line p-1">
            {themeModes.map((t) => (
              <Chip key={t.key} active={mode === t.key} onClick={() => setMode(t.key)}>
                {t.label}
              </Chip>
            ))}
          </div>
        </Pref>
        <Pref label="Langue" help="L'anglais arrive bientôt.">
          <Select
            value={lang}
            onChange={setLang}
            align="right"
            options={[
              { value: 'fr', label: 'Français' },
              { value: 'en', label: 'English (à venir)' },
            ]}
          />
        </Pref>
        <Pref label="Format de date" help={`Aperçu : ${formatDate(new Date(), dateFmt)}`}>
          <Select
            value={dateFmt}
            onChange={setDateFmt}
            align="right"
            options={[
              { value: 'locale', label: 'Localité (fr-FR)' },
              { value: 'dmy', label: 'JJ/MM/AAAA' },
              { value: 'iso', label: 'AAAA-MM-JJ' },
            ]}
          />
        </Pref>
        <Pref label="Période par défaut" help="Fenêtre affichée à l'ouverture du tableau de bord et du patrimoine.">
          <Select
            value={win}
            onChange={setWin}
            align="right"
            options={TIME_WINDOWS.map((w) => ({ value: w, label: windowLabels[w] }))}
          />
        </Pref>
        <Pref label="Devise" help="Base de valorisation (multidevise à venir).">
          <span className="tnum rounded-[var(--radius-sm)] border border-line px-3 py-2 text-sm text-ink-soft">
            EUR (€)
          </span>
        </Pref>
      </div>
    </Card>
  );
}

interface Session {
  id: string;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  current: boolean;
}

function describeAgent(ua: string | null): string {
  if (!ua) return 'Appareil inconnu';
  const browser = /Firefox/.test(ua)
    ? 'Firefox'
    : /Edg/.test(ua)
      ? 'Edge'
      : /Chrome/.test(ua)
        ? 'Chrome'
        : /Safari/.test(ua)
          ? 'Safari'
          : 'Navigateur';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iOS/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  return os ? `${browser} · ${os}` : browser;
}

function SecurityTab() {
  const qc = useQueryClient();
  const { data: sessions } = useQuery({
    queryKey: ['sessions'],
    queryFn: () => api.get<Session[]>('/auth/sessions'),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.del(`/auth/sessions/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sessions'] }),
  });
  const revokeOthers = useMutation({
    mutationFn: () => api.post('/auth/sessions/revoke-others'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sessions'] }),
  });
  const others = (sessions ?? []).filter((s) => !s.current).length;

  return (
    <div className="flex flex-col gap-4">
      <Card className="animate-rise !p-0 overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h3 className="font-display text-lg tracking-tight">Appareils connectés</h3>
            <p className="mt-1 text-sm text-ink-soft">
              Sessions actives (jetons « se souvenir de moi »). Révoquez celles que vous ne
              reconnaissez pas.
            </p>
          </div>
          {others > 0 && (
            <button
              onClick={() => revokeOthers.mutate()}
              disabled={revokeOthers.isPending}
              className="shrink-0 rounded-[var(--radius-sm)] border border-line-strong px-3 py-2 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink"
            >
              Déconnecter les autres ({others})
            </button>
          )}
        </div>
        {sessions?.length ? (
          <ul>
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center justify-between border-b border-line px-5 py-3 last:border-0">
                <div>
                  <p className="text-sm font-medium">
                    {describeAgent(s.userAgent)}
                    {s.current && (
                      <span className="ml-2 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                        session actuelle
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-ink-faint">
                    Depuis le {formatDate(s.createdAt)} · expire le {formatDate(s.expiresAt)}
                  </p>
                </div>
                {!s.current && (
                  <button
                    onClick={() => revoke.mutate(s.id)}
                    disabled={revoke.isPending}
                    aria-label="Révoquer"
                    className="rounded p-2 text-ink-faint hover:bg-surface-2 hover:text-negative"
                  >
                    <IconTrash width={16} height={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-5 text-sm text-ink-faint">Aucune autre session active.</p>
        )}
      </Card>

      <TwoFactorCard />
    </div>
  );
}

function TwoFactorCard() {
  const qc = useQueryClient();
  const { data: status } = useQuery({
    queryKey: ['totp-status'],
    queryFn: () => api.get<TotpStatus>('/auth/2fa/status'),
  });

  // Local flow state: the pending setup (secret + QR) and the code being typed.
  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [code, setCode] = useState('');
  const [disabling, setDisabling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Freshly minted recovery codes, shown exactly once until dismissed.
  const [freshCodes, setFreshCodes] = useState<string[] | null>(null);

  const invalidate = () => qc.invalidateQueries({ queryKey: ['totp-status'] });
  const onlyDigits = (v: string) => v.replace(/\D/g, '').slice(0, 6);

  const startSetup = useMutation({
    mutationFn: () => api.post<TotpSetup>('/auth/2fa/setup'),
    onSuccess: (s) => {
      setError(null);
      setCode('');
      setSetup(s);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Échec de la configuration'),
  });

  const enable = useMutation({
    mutationFn: () => api.post<RecoveryCodesResponse>('/auth/2fa/enable', { code }),
    onSuccess: (r) => {
      setSetup(null);
      setCode('');
      setError(null);
      setFreshCodes(r.recoveryCodes);
      void invalidate();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Code invalide'),
  });

  const disable = useMutation({
    mutationFn: () => api.post('/auth/2fa/disable', { code }),
    onSuccess: () => {
      setDisabling(false);
      setCode('');
      setError(null);
      setFreshCodes(null);
      void invalidate();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Code invalide'),
  });

  const regenerate = useMutation({
    mutationFn: () => api.post<RecoveryCodesResponse>('/auth/2fa/recovery-codes'),
    onSuccess: (r) => {
      setError(null);
      setFreshCodes(r.recoveryCodes);
      void invalidate();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Échec de la régénération'),
  });

  function cancel() {
    setSetup(null);
    setDisabling(false);
    setCode('');
    setError(null);
  }

  const enabled = status?.enabled ?? false;

  return (
    <Card className="animate-rise">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-display text-lg tracking-tight">Double authentification (2FA)</h3>
            {enabled ? (
              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                activée
              </span>
            ) : (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-faint">
                désactivée
              </span>
            )}
          </div>
          <p className="mt-1 max-w-prose text-sm text-ink-soft">
            Protégez votre compte avec un code à usage unique généré par une application
            d'authentification (Google Authenticator, Aegis, etc.).
          </p>
        </div>
        {enabled && !disabling && (
          <Button variant="outline" onClick={() => setDisabling(true)}>
            Désactiver
          </Button>
        )}
        {!enabled && !setup && (
          <Button onClick={() => startSetup.mutate()} disabled={startSetup.isPending}>
            {startSetup.isPending ? '…' : 'Activer'}
          </Button>
        )}
      </div>

      {/* Setup step: show the QR + secret, then confirm with a code. */}
      {!enabled && setup && (
        <div className="mt-5 flex flex-col gap-4 border-t border-line pt-5 sm:flex-row sm:items-start">
          <img
            src={setup.qrDataUrl}
            alt="QR code de configuration 2FA"
            className="h-40 w-40 shrink-0 rounded-[var(--radius-sm)] border border-line bg-paper p-2"
          />
          <div className="flex-1">
            <p className="text-sm text-ink-soft">
              Scannez ce QR code, ou saisissez cette clé manuellement :
            </p>
            <code className="mt-2 block break-all rounded-[var(--radius-sm)] bg-surface-2 px-3 py-2 font-mono text-sm">
              {setup.secret}
            </code>
            <div className="mt-4 flex items-end gap-3">
              <div className="flex-1">
                <TextField
                  id="totp-enable-code"
                  label="Code à 6 chiffres"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(onlyDigits(e.target.value))}
                  placeholder="000000"
                />
              </div>
              <Button
                onClick={() => enable.mutate()}
                disabled={code.length !== 6 || enable.isPending}
              >
                {enable.isPending ? '…' : 'Confirmer'}
              </Button>
              <Button variant="ghost" onClick={cancel}>
                Annuler
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Disable step: confirm with a code. */}
      {enabled && disabling && (
        <div className="mt-5 flex items-end gap-3 border-t border-line pt-5">
          <div className="flex-1 sm:max-w-xs">
            <TextField
              id="totp-disable-code"
              label="Code à 6 chiffres pour désactiver"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(onlyDigits(e.target.value))}
              placeholder="000000"
            />
          </div>
          <Button
            variant="outline"
            onClick={() => disable.mutate()}
            disabled={code.length !== 6 || disable.isPending}
          >
            {disable.isPending ? '…' : 'Confirmer la désactivation'}
          </Button>
          <Button variant="ghost" onClick={cancel}>
            Annuler
          </Button>
        </div>
      )}

      {/* Freshly minted recovery codes: shown exactly once. */}
      {freshCodes && (
        <RecoveryCodesBox codes={freshCodes} onDismiss={() => setFreshCodes(null)} />
      )}

      {/* Recovery codes management, visible once 2FA is on. */}
      {enabled && !disabling && !freshCodes && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
          <div>
            <p className="text-sm font-medium">Codes de récupération</p>
            <p className="max-w-prose text-xs text-ink-faint">
              Codes restants : {status?.recoveryCodesLeft ?? 0}. Utilisez-en un si vous perdez
              l'accès à votre application d'authentification.
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() => regenerate.mutate()}
            disabled={regenerate.isPending}
          >
            {regenerate.isPending ? '…' : 'Régénérer les codes'}
          </Button>
        </div>
      )}

      {error && <p className="mt-3 text-sm text-negative">{error}</p>}
    </Card>
  );
}

function RecoveryCodesBox({ codes, onDismiss }: { codes: string[]; onDismiss: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join('\n');

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  function download() {
    const blob = new Blob([`${text}\n`], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'badlen-codes-recuperation.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mt-5 rounded-[var(--radius-sm)] border border-brand bg-brand-soft p-4">
      <p className="text-sm font-medium text-brand">
        Conservez ces codes de récupération en lieu sûr. Ils ne seront plus jamais affichés et les
        anciens codes ne sont plus valides.
      </p>
      <p className="mt-1 text-xs text-ink-soft">
        Chaque code ne fonctionne qu'une seule fois, en remplacement de votre application
        d'authentification.
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-2 max-sm:grid-cols-1">
        {codes.map((c) => (
          <li
            key={c}
            className="rounded-[var(--radius-sm)] bg-surface px-3 py-2 text-center font-mono text-sm tracking-wider"
          >
            {c}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button onClick={copy}>{copied ? 'Copié' : 'Copier'}</Button>
        <Button variant="outline" onClick={download}>
          Télécharger
        </Button>
        <Button variant="ghost" onClick={onDismiss}>
          J'ai sauvegardé mes codes
        </Button>
      </div>
    </div>
  );
}

function AboutCard() {
  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">À propos</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-ink-faint">Application</dt>
        <dd className="font-medium">Badlen — gestionnaire de patrimoine</dd>
        <dt className="text-ink-faint">Version</dt>
        <dd className="tnum font-medium">{__APP_COMMIT__}</dd>
        <dt className="text-ink-faint">Licence</dt>
        <dd className="font-medium">AGPL-3.0</dd>
        <dt className="text-ink-faint">Code source</dt>
        <dd>
          <a
            href="https://github.com/Metalhearf/badlen"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-brand hover:underline"
          >
            github.com/Metalhearf/badlen
          </a>
        </dd>
      </dl>
    </Card>
  );
}

function Pref({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="max-w-prose text-xs text-ink-faint">{help}</p>
      </div>
      {children}
    </div>
  );
}

function DataCard() {
  const qc = useQueryClient();
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function exportData() {
    setError(null);
    try {
      const data = await api.get<unknown>('/data/export?scope=personal');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      // Horodatage complet (AAAA-MM-JJ_HH-MM-SS) pour ne pas écraser un export du même jour.
      a.download = `badlen-export-${new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-')}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Échec de l’export');
    }
  }

  const importMut = useMutation({
    mutationFn: (data: unknown) =>
      api.post<Record<string, number>>('/data/import', data as Record<string, unknown>),
    onSuccess: (r) => {
      setResult(
        `${r.accounts} comptes, ${r.holdings} lignes, ${r.balances} soldes, ${r.transactions} transactions, ${r.categories} catégories importés.`,
      );
      void qc.invalidateQueries();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Échec de l’import'),
  });

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    setError(null);
    setResult(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      importMut.mutate(JSON.parse(await file.text()));
    } catch {
      setError('Fichier JSON invalide');
    }
    e.target.value = '';
  }

  return (
    <Card className="animate-rise">
      <h3 className="font-display text-lg tracking-tight">Vos données</h3>
      <p className="mt-1 max-w-prose text-sm text-ink-soft">
        Sauvegardez ou transférez vos comptes, positions, soldes et transactions (hors historiques
        de prix récupérés automatiquement). Le fichier JSON est éditable et réimportable.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={exportData}>Exporter mes données</Button>
        <label className="cursor-pointer text-sm text-ink-soft">
          <span className="rounded-[var(--radius-sm)] border border-line-strong px-4 py-2.5 hover:bg-surface-2">
            {importMut.isPending ? 'Import…' : 'Importer un fichier'}
          </span>
          <input type="file" accept=".json" onChange={onFile} className="hidden" />
        </label>
      </div>
      {result && <p className="mt-3 text-sm text-positive">{result}</p>}
      {error && <p className="mt-3 text-sm text-negative">{error}</p>}
    </Card>
  );
}

function CredentialCard({
  provider,
  current,
}: {
  provider: { key: string; name: string; help: string };
  current?: CredentialInfo;
}) {
  const qc = useQueryClient();
  const [value, setValue] = useState('');
  const invalidate = () => qc.invalidateQueries({ queryKey: ['credentials'] });

  const save = useMutation({
    mutationFn: () => api.put(`/credentials/${provider.key}`, { value }),
    onSuccess: () => {
      setValue('');
      void invalidate();
    },
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/credentials/${provider.key}`),
    onSuccess: () => void invalidate(),
  });

  return (
    <Card className="animate-rise">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-display text-lg tracking-tight">{provider.name}</h3>
            {current ? (
              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                configurée ••••{current.hint}
              </span>
            ) : (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-faint">
                non configurée
              </span>
            )}
          </div>
          <p className="mt-1 max-w-prose text-sm text-ink-soft">{provider.help}</p>
        </div>
        {current && (
          <button
            onClick={() => remove.mutate()}
            disabled={remove.isPending}
            className="text-xs text-ink-faint hover:text-negative"
          >
            Supprimer
          </button>
        )}
      </div>
      <div className="mt-4 flex items-end gap-3">
        <div className="flex-1">
          <TextField
            id={`cred-${provider.key}`}
            label={current ? 'Remplacer la clé' : 'Clé'}
            type="password"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Collez votre clé…"
            spellCheck={false}
            autoComplete="off"
          />
        </div>
        <Button onClick={() => save.mutate()} disabled={!value.trim() || save.isPending}>
          {save.isPending ? '…' : 'Enregistrer'}
        </Button>
      </div>
    </Card>
  );
}
