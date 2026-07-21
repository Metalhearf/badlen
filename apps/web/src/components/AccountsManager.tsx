import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AssetClass } from '@badlen/shared';
import { api, ApiError } from '../lib/api';
import { Button, Card, Select, TextField } from './ui';
import { formatEur, formatPct, signClass } from '../lib/format';
import { ACCOUNT_TYPE_LABEL, ASSET_CLASS_COLOR } from '../lib/assetClasses';
import {
  IconRefresh,
  IconArchive,
  IconArchiveRestore,
  IconTrash,
  IconEdit,
  IconArrowUp,
  IconArrowDown,
  IconPlus,
} from './icons';

interface AccountRow {
  id: string;
  name: string;
  type: string;
  institution: string | null;
  assetClass: AssetClass;
  valueEur: string;
  gainAbs: string | null;
  gainPct: number | null;
  costBasis: string | null;
  archived: boolean;
}

const MANUAL_TYPES = ['checking', 'savings', 'cto', 'pea', 'av', 'crowdlending', 'other'];

type SortKey = 'name' | 'institution' | 'valueEur' | 'gainPct';

export function AccountsManager() {
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['accounts'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const { data: accounts, isLoading } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });

  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({
    key: 'valueEur',
    dir: 'desc',
  });
  const [toDelete, setToDelete] = useState<AccountRow | null>(null);
  const [toEdit, setToEdit] = useState<AccountRow | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const syncMut = useMutation({
    mutationFn: (id: string) => api.post(`/accounts/${id}/sync`),
    onSuccess: invalidate,
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => api.del(`/accounts/${id}`),
    onSuccess: () => {
      setToDelete(null);
      invalidate();
    },
  });
  const archiveMut = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      api.patch(`/accounts/${id}`, { archived }),
    onSuccess: invalidate,
  });

  const total = (accounts ?? []).reduce((s, a) => s + Number(a.valueEur), 0);

  const sorted = useMemo(() => {
    const rows = [...(accounts ?? [])];
    const dir = sort.dir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      let cmp = 0;
      if (sort.key === 'name') cmp = a.name.localeCompare(b.name);
      else if (sort.key === 'institution')
        cmp = (a.institution ?? '').localeCompare(b.institution ?? '');
      else if (sort.key === 'valueEur') cmp = Number(a.valueEur) - Number(b.valueEur);
      else cmp = (a.gainPct ?? -Infinity) - (b.gainPct ?? -Infinity);
      return cmp * dir;
    });
    return rows;
  }, [accounts, sort]);

  const toggleSort = (key: SortKey) =>
    setSort((s) =>
      s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' },
    );

  return (
    <div className="flex flex-col gap-6">
      <Card className="animate-rise overflow-hidden !p-0">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h3 className="font-display text-lg tracking-tight">Vos comptes</h3>
            <p className="text-xs text-ink-faint">Performance calculée depuis l'acquisition.</p>
          </div>
          <span className="tnum text-sm font-medium">{formatEur(total)}</span>
        </div>
        {isLoading ? (
          <p className="px-5 py-6 text-sm text-ink-faint">Chargement…</p>
        ) : (accounts ?? []).length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-faint">Aucun compte. Ajoutez-en un ci-dessus.</p>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                <SortHeader label="Compte" col="name" sort={sort} onClick={toggleSort} className="pl-5 text-left" />
                <SortHeader label="Établissement" col="institution" sort={sort} onClick={toggleSort} className="text-left" />
                <SortHeader label="Valeur" col="valueEur" sort={sort} onClick={toggleSort} className="text-right" />
                <SortHeader label="+/- value" col="gainPct" sort={sort} onClick={toggleSort} className="text-right" />
                <th className="py-2.5 pr-5 pl-4 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((a) => (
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
                    className={`py-3 text-right tnum ${a.gainPct !== null ? signClass(a.gainPct) : 'text-ink-faint'}`}
                  >
                    {a.gainAbs !== null && a.gainPct !== null ? (
                      <div className="leading-tight">
                        <div>
                          {Number(a.gainAbs) >= 0 ? '+' : ''}
                          {formatEur(a.gainAbs)}
                        </div>
                        <div className="text-xs opacity-80">{formatPct(a.gainPct)}</div>
                      </div>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-3 pr-5 pl-4 text-right">
                    <div className="flex justify-end gap-0.5">
                      {a.type === 'crypto_wallet' && (
                        <IconBtn label="Synchroniser" onClick={() => syncMut.mutate(a.id)} disabled={syncMut.isPending}>
                          <IconRefresh width={16} height={16} />
                        </IconBtn>
                      )}
                      <IconBtn label="Modifier" onClick={() => setToEdit(a)}>
                        <IconEdit width={16} height={16} />
                      </IconBtn>
                      <IconBtn
                        label={a.archived ? 'Réactiver' : 'Archiver'}
                        onClick={() => archiveMut.mutate({ id: a.id, archived: !a.archived })}
                        disabled={archiveMut.isPending}
                      >
                        {a.archived ? (
                          <IconArchiveRestore width={16} height={16} />
                        ) : (
                          <IconArchive width={16} height={16} />
                        )}
                      </IconBtn>
                      <IconBtn label="Supprimer" danger onClick={() => setToDelete(a)}>
                        <IconTrash width={16} height={16} />
                      </IconBtn>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </Card>

      <div>
        <button
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border border-line-strong px-4 py-2.5 text-sm font-medium text-ink-soft hover:bg-surface-2 hover:text-ink"
        >
          <IconPlus width={16} height={16} />
          {showAdd ? 'Masquer' : 'Ajouter un compte ou une ligne'}
        </button>
        {showAdd && (
          <div className="mt-4 grid grid-cols-3 gap-6 max-lg:grid-cols-1">
            <AddCryptoCard onDone={invalidate} />
            <AddManualCard onDone={invalidate} />
            <AddEtfCard accounts={accounts ?? []} onDone={invalidate} />
          </div>
        )}
      </div>

      {toEdit && (
        <EditDialog account={toEdit} onClose={() => setToEdit(null)} onSaved={invalidate} />
      )}

      {toDelete && (
        <ConfirmDialog
          title="Supprimer ce compte ?"
          body={
            <>
              <b className="text-ink">{toDelete.name}</b> et toutes ses données (positions, soldes,
              transactions) seront définitivement supprimés. Cette action est irréversible.
            </>
          }
          confirmLabel={deleteMut.isPending ? 'Suppression…' : 'Supprimer'}
          onCancel={() => setToDelete(null)}
          onConfirm={() => deleteMut.mutate(toDelete.id)}
          pending={deleteMut.isPending}
        />
      )}
    </div>
  );
}

function SortHeader({
  label,
  col,
  sort,
  onClick,
  className,
}: {
  label: string;
  col: SortKey;
  sort: { key: SortKey; dir: 'asc' | 'desc' };
  onClick: (k: SortKey) => void;
  className?: string;
}) {
  const active = sort.key === col;
  return (
    <th className={`py-2.5 font-medium ${className ?? ''}`}>
      <button
        onClick={() => onClick(col)}
        className={`inline-flex items-center gap-1 hover:text-ink ${active ? 'text-ink' : ''}`}
      >
        {label}
        {active &&
          (sort.dir === 'asc' ? (
            <IconArrowUp width={12} height={12} />
          ) : (
            <IconArrowDown width={12} height={12} />
          ))}
      </button>
    </th>
  );
}

function IconBtn({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`rounded p-2 text-ink-soft transition-colors hover:bg-surface-2 disabled:opacity-40 ${
        danger ? 'hover:text-negative' : 'hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}

function EditDialog({
  account,
  onClose,
  onSaved,
}: {
  account: AccountRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(account.name);
  const [institution, setInstitution] = useState(account.institution ?? '');
  const [costBasis, setCostBasis] = useState(account.costBasis ?? '');
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: () =>
      api.patch(`/accounts/${account.id}`, {
        name,
        institution: institution || undefined,
        costBasis: costBasis === '' ? undefined : Number(costBasis),
      }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Échec'),
  });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-4 font-display text-lg tracking-tight">Modifier le compte</h3>
        <div className="flex flex-col gap-3">
          <TextField id="edit-name" label="Nom" value={name} onChange={(e) => setName(e.target.value)} />
          <TextField
            id="edit-inst"
            label="Établissement"
            value={institution}
            onChange={(e) => setInstitution(e.target.value)}
            placeholder="Boursorama"
          />
          <TextField
            id="edit-costbasis"
            type="number"
            step="0.01"
            label="Prix de revient (€, optionnel)"
            value={costBasis}
            onChange={(e) => setCostBasis(e.target.value)}
            placeholder="Montant investi de votre poche"
          />
        </div>
        {error && <p className="mt-3 text-sm text-negative">{error}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={mut.isPending}>
            Annuler
          </Button>
          <Button onClick={() => mut.mutate()} disabled={!name.trim() || mut.isPending}>
            {mut.isPending ? '…' : 'Enregistrer'}
          </Button>
        </div>
      </div>
    </div>
  );
}

function ConfirmDialog({
  title,
  body,
  confirmLabel,
  onCancel,
  onConfirm,
  pending,
}: {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  pending?: boolean;
}) {
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="font-display text-lg tracking-tight">{title}</h3>
        <p className="mt-2 text-sm text-ink-soft">{body}</p>
        <div className="mt-5 flex justify-end gap-3">
          <Button variant="outline" onClick={onCancel} disabled={pending}>
            Annuler
          </Button>
          <button
            onClick={onConfirm}
            disabled={pending}
            className="inline-flex items-center justify-center rounded-[var(--radius-sm)] bg-negative px-4 py-2.5 text-sm font-medium text-paper hover:brightness-110 disabled:opacity-50"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function AddCryptoCard({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [chain, setChain] = useState<'BTC' | 'ETH'>('BTC');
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
      chain,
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
          <Select
            fullWidth
            value={chain}
            onChange={setChain}
            options={[
              { value: 'BTC', label: 'Bitcoin (BTC)' },
              { value: 'ETH', label: 'Ethereum (ETH)' },
            ]}
          />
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
  const [type, setType] = useState('checking');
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
      type,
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
            <Select
              fullWidth
              value={type}
              onChange={setType}
              options={MANUAL_TYPES.map((t) => ({ value: t, label: ACCOUNT_TYPE_LABEL[t] ?? t }))}
            />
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
  const [accountId, setAccountId] = useState('');
  const targets = accounts.filter((a) => INVESTMENT_TYPES.includes(a.type));

  const mut = useMutation({
    mutationFn: (body: {
      accountId: string;
      isin: string;
      quantity: number;
      costBasis?: number;
      feesTotal?: number;
    }) =>
      api.post(`/accounts/${body.accountId}/holdings`, {
        isin: body.isin,
        quantity: body.quantity,
        costBasis: body.costBasis,
        feesTotal: body.feesTotal,
      }),
    onSuccess: () => {
      setError(null);
      onDone();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Échec'),
  });

  const acctId = accountId || targets[0]?.id || '';

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const costRaw = Number(f.get('cost'));
    const feesRaw = Number(f.get('fees'));
    mut.mutate({
      accountId: acctId,
      isin: String(f.get('isin')).trim().toUpperCase(),
      quantity: Number(f.get('quantity')),
      costBasis: Number.isNaN(costRaw) || costRaw === 0 ? undefined : costRaw,
      feesTotal: Number.isNaN(feesRaw) || feesRaw === 0 ? undefined : feesRaw,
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
            <Select
              fullWidth
              value={acctId}
              onChange={setAccountId}
              options={targets.map((a) => ({ value: a.id, label: a.name }))}
            />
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
          <TextField
            id="e-fees"
            name="fees"
            type="number"
            step="0.01"
            label="Frais (€)"
            placeholder="0.00"
          />
          {error && <p className="text-sm text-negative">{error}</p>}
          <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
            {mut.isPending ? 'Ajout…' : 'Ajouter la ligne'}
          </Button>
        </form>
      )}
    </Card>
  );
}
