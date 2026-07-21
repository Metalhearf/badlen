import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { API_KEY_SCOPES, API_KEY_SCOPE_LABELS, type ApiKeyScope } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { formatDate } from '../../lib/prefs';
import { copyText } from '../../lib/clipboard';
import { Button, Card, TextField } from '../../components/ui';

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

export function CredentialsTab() {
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
    setCopied(await copyText(fresh.key));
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
