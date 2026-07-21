import { useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../auth/AuthProvider';
import { Button, Card, TextField } from '../components/ui';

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

export function Reglages() {
  const { user } = useAuth();
  const { data: creds } = useQuery({
    queryKey: ['credentials'],
    queryFn: () => api.get<CredentialInfo[]>('/credentials'),
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">Réglages</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Compte et clés d'API. Les clés sont chiffrées (AES-256-GCM) et ne quittent jamais votre
          serveur.
        </p>
      </div>

      <Card className="animate-rise">
        <h3 className="mb-3 font-display text-lg tracking-tight">Compte</h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          <dt className="text-ink-faint">Nom d'utilisateur</dt>
          <dd className="font-medium">{user?.username}</dd>
          <dt className="text-ink-faint">Email</dt>
          <dd className="font-medium">{user?.email}</dd>
        </dl>
      </Card>

      <div className="flex flex-col gap-4">
        {PROVIDERS.map((p) => (
          <CredentialCard
            key={p.key}
            provider={p}
            current={creds?.find((c) => c.provider === p.key)}
          />
        ))}
      </div>

      <DataCard />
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
      a.download = `badlen-export-${new Date().toISOString().slice(0, 10)}.json`;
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
