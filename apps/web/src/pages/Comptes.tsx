import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AssetClass } from '@badlen/shared';
import { api, ApiError } from '../lib/api';
import { Button, Card, TextField } from '../components/ui';
import { formatEur, formatPct, signClass } from '../lib/format';
import { ACCOUNT_TYPE_LABEL, ASSET_CLASS_COLOR } from '../lib/assetClasses';

interface AccountRow {
  id: string;
  name: string;
  type: string;
  institution: string | null;
  assetClass: AssetClass;
  valueEur: string;
  gainPct: number | null;
  archived: boolean;
}

const MANUAL_TYPES = ['checking', 'savings', 'cto', 'pea', 'av', 'crowdlending', 'other'];

export function Comptes() {
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['accounts'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const { data: accounts, isLoading } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });

  const syncMut = useMutation({
    mutationFn: (id: string) => api.post(`/accounts/${id}/sync`),
    onSuccess: invalidate,
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => api.del(`/accounts/${id}`),
    onSuccess: invalidate,
  });
  const archiveMut = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      api.patch(`/accounts/${id}`, { archived }),
    onSuccess: invalidate,
  });

  const total = (accounts ?? []).reduce((s, a) => s + Number(a.valueEur), 0);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">Comptes</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Portefeuilles crypto synchronisés on-chain et comptes déclaratifs.
        </p>
      </div>

      <div className="grid grid-cols-3 gap-6 max-lg:grid-cols-1">
        <AddCryptoCard onDone={invalidate} />
        <AddManualCard onDone={invalidate} />
        <AddEtfCard accounts={accounts ?? []} onDone={invalidate} />
      </div>

      <Card className="animate-rise overflow-hidden !p-0">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h3 className="font-display text-lg tracking-tight">Vos comptes</h3>
          <span className="tnum text-sm font-medium">{formatEur(total)}</span>
        </div>
        {isLoading ? (
          <p className="px-5 py-6 text-sm text-ink-faint">Chargement…</p>
        ) : (accounts ?? []).length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-faint">Aucun compte. Ajoutez-en un ci-dessus.</p>
        ) : (
          <table className="w-full text-sm">
            <tbody>
              {accounts!.map((a) => (
                <tr
                  key={a.id}
                  className={`border-b border-line last:border-0 hover:bg-surface-2 ${a.archived ? 'opacity-55' : ''}`}
                >
                  <td className="py-3 pl-5">
                    <span
                      className="mr-3 inline-block h-2 w-2 rounded-full align-middle"
                      style={{ background: ASSET_CLASS_COLOR[a.assetClass] }}
                    />
                    <span className="font-medium">{a.name}</span>
                    <span className="ml-2 text-xs text-ink-faint">
                      {ACCOUNT_TYPE_LABEL[a.type] ?? a.type}
                    </span>
                    {a.archived && (
                      <span className="ml-2 rounded-full border border-line px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-ink-faint">
                        Archivé
                      </span>
                    )}
                  </td>
                  <td className="py-3 text-ink-faint">{a.institution ?? '—'}</td>
                  <td className="py-3 text-right tnum font-medium">{formatEur(a.valueEur)}</td>
                  <td
                    className={`w-16 py-3 text-right tnum ${a.gainPct !== null ? signClass(a.gainPct) : 'text-ink-faint'}`}
                  >
                    {a.gainPct !== null ? formatPct(a.gainPct) : '—'}
                  </td>
                  <td className="py-3 pr-5 pl-4 text-right">
                    <div className="flex justify-end gap-1">
                      {a.type === 'crypto_wallet' && (
                        <button
                          onClick={() => syncMut.mutate(a.id)}
                          disabled={syncMut.isPending}
                          className="rounded px-2 py-1 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink"
                        >
                          Sync
                        </button>
                      )}
                      <button
                        onClick={() => archiveMut.mutate({ id: a.id, archived: !a.archived })}
                        disabled={archiveMut.isPending}
                        className="rounded px-2 py-1 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink"
                      >
                        {a.archived ? 'Réactiver' : 'Archiver'}
                      </button>
                      <button
                        onClick={() => deleteMut.mutate(a.id)}
                        disabled={deleteMut.isPending}
                        className="rounded px-2 py-1 text-xs text-ink-faint hover:bg-surface-2 hover:text-negative"
                      >
                        Suppr.
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function AddCryptoCard({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: (body: { name: string; chain: string; address: string }) =>
      api.post('/accounts', { ...body, type: 'crypto_wallet' }),
    onSuccess: () => {
      setError(null);
      onDone();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Échec'),
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    mut.mutate({
      name: String(f.get('name')),
      chain: String(f.get('chain')),
      address: String(f.get('address')).trim(),
    });
    e.currentTarget.reset();
  }

  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">Portefeuille crypto</h3>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <TextField id="c-name" name="name" label="Nom" placeholder="Portefeuille BTC" required />
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
            Chaîne
          </span>
          <select
            name="chain"
            className="w-full rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm"
          >
            <option value="BTC">Bitcoin (BTC)</option>
            <option value="ETH">Ethereum (ETH)</option>
          </select>
        </label>
        <TextField
          id="c-addr"
          name="address"
          label="Adresse publique"
          placeholder="bc1… / 0x…"
          required
          spellCheck={false}
        />
        {error && <p className="text-sm text-negative">{error}</p>}
        <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
          {mut.isPending ? 'Ajout…' : 'Ajouter et synchroniser'}
        </Button>
      </form>
    </Card>
  );
}

function AddManualCard({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async (body: {
      name: string;
      type: string;
      institution?: string;
      balance: number;
    }) => {
      const account = await api.post<{ id: string }>('/accounts', {
        name: body.name,
        type: body.type,
        institution: body.institution || undefined,
      });
      if (!Number.isNaN(body.balance)) {
        await api.post(`/accounts/${account.id}/balance`, { balance: body.balance });
      }
    },
    onSuccess: () => {
      setError(null);
      onDone();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Échec'),
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    mut.mutate({
      name: String(f.get('name')),
      type: String(f.get('type')),
      institution: String(f.get('institution') ?? ''),
      balance: Number(f.get('balance')),
    });
    e.currentTarget.reset();
  }

  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">Compte déclaratif</h3>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <TextField id="m-name" name="name" label="Nom" placeholder="Livret A" required />
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              Type
            </span>
            <select
              name="type"
              className="w-full rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm"
            >
              {MANUAL_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ACCOUNT_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <TextField
            id="m-inst"
            name="institution"
            label="Établissement"
            placeholder="Boursorama"
          />
          <TextField
            id="m-bal"
            name="balance"
            type="number"
            step="0.01"
            label="Solde (€)"
            placeholder="0.00"
          />
        </div>
        {error && <p className="text-sm text-negative">{error}</p>}
        <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
          {mut.isPending ? 'Ajout…' : 'Ajouter'}
        </Button>
      </form>
    </Card>
  );
}

const INVESTMENT_TYPES = ['cto', 'pea', 'av'];

function AddEtfCard({ accounts, onDone }: { accounts: AccountRow[]; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const targets = accounts.filter((a) => INVESTMENT_TYPES.includes(a.type));

  const mut = useMutation({
    mutationFn: (body: { accountId: string; isin: string; quantity: number; costBasis?: number }) =>
      api.post(`/accounts/${body.accountId}/holdings`, {
        isin: body.isin,
        quantity: body.quantity,
        costBasis: body.costBasis,
      }),
    onSuccess: () => {
      setError(null);
      onDone();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Échec'),
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const costRaw = Number(f.get('cost'));
    mut.mutate({
      accountId: String(f.get('accountId')),
      isin: String(f.get('isin')).trim().toUpperCase(),
      quantity: Number(f.get('quantity')),
      costBasis: Number.isNaN(costRaw) || costRaw === 0 ? undefined : costRaw,
    });
    e.currentTarget.reset();
  }

  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">Ligne ETF</h3>
      {targets.length === 0 ? (
        <p className="text-sm text-ink-faint">
          Créez d'abord un compte PEA, CTO ou assurance-vie pour y ajouter des ETF par ISIN.
        </p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              Compte
            </span>
            <select
              name="accountId"
              className="w-full rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm"
            >
              {targets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <TextField id="e-isin" name="isin" label="ISIN" placeholder="LU1681043599" required />
          <div className="grid grid-cols-2 gap-3">
            <TextField
              id="e-qty"
              name="quantity"
              type="number"
              step="0.0001"
              label="Quantité"
              placeholder="10"
              required
            />
            <TextField
              id="e-cost"
              name="cost"
              type="number"
              step="0.01"
              label="Prix de revient (€)"
              placeholder="6000"
            />
          </div>
          {error && <p className="text-sm text-negative">{error}</p>}
          <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
            {mut.isPending ? 'Ajout…' : 'Ajouter la ligne'}
          </Button>
        </form>
      )}
    </Card>
  );
}
