import { Fragment, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import type { AssetClass } from '@badlen/shared';
import { api, ApiError } from '../lib/api';
import { Button, Card, Chip, Select, TextField, Skeleton } from './ui';
import { formatEur, formatPct, signClass } from '../lib/format';
import { ACCOUNT_TYPE_LABEL, CATEGORY_COLOR } from '../lib/assetClasses';
import { TOOLTIP_STYLE } from '../lib/chart';
import { usePersistentState } from '../lib/usePersistentState';
import {
  IconRefresh,
  IconArchive,
  IconArchiveRestore,
  IconTrash,
  IconEdit,
  IconPlus,
} from './icons';
import {
  useAccountSort,
  SortHeader,
  AccountColorDot,
  ArchivedBadge,
  accountCategory,
} from './accountsTable';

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
  openedAt: string | null;
}

const MANUAL_TYPES = [
  'checking',
  'savings',
  'cto',
  'pea',
  'av',
  'crowdlending',
  'real_estate',
  'loan',
  'other',
];

export function AccountsManager() {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['accounts'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const { data: accounts, isLoading } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });

  const { sort, toggleSort, sortAccounts } = useAccountSort();
  const [toDelete, setToDelete] = useState<AccountRow | null>(null);
  const [toEdit, setToEdit] = useState<AccountRow | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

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
  const archivedCount = (accounts ?? []).filter((a) => a.archived).length;

  const sorted = useMemo(() => {
    const list = showArchived ? (accounts ?? []) : (accounts ?? []).filter((a) => !a.archived);
    return sortAccounts(list);
  }, [accounts, sortAccounts, showArchived]);

  const [grouped, setGrouped] = usePersistentState('badlen:accounts:grouped', false);

  // Groups by account category (for the grouped view + the category donut).
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; total: number; accounts: AccountRow[] }>();
    for (const a of sorted) {
      const { key, label } = accountCategory(a.type);
      const g = map.get(key) ?? { key, label, total: 0, accounts: [] };
      g.total += Number(a.valueEur);
      g.accounts.push(a);
      map.set(key, g);
    }
    return [...map.values()].sort((x, y) => y.total - x.total);
  }, [sorted]);
  // Share denominator = positive (asset) categories only; debts are shown but not shared.
  const assetTotal = groups.reduce((s, g) => s + Math.max(0, g.total), 0);

  const renderRow = (a: AccountRow, inGroup = false): ReactNode => {
    const typeLabel = ACCOUNT_TYPE_LABEL[a.type] ?? a.type;
    const showType = typeLabel.toLowerCase() !== a.name.toLowerCase();
    return (
      <tr
        key={a.id}
        className={`border-b border-line last:border-0 hover:bg-surface-2 ${a.archived ? 'opacity-55' : ''}`}
      >
        <td className="py-3 pl-5">
          <AccountColorDot assetClass={a.assetClass} />
          <span className="font-medium">{a.name}</span>
          {showType && <span className="ml-2 text-xs text-ink-faint">{typeLabel}</span>}
          {a.archived && <ArchivedBadge />}
        </td>
        <td className="py-3 text-ink-soft">{inGroup ? '' : accountCategory(a.type).label}</td>
        <td className="py-3 text-ink-faint">{a.institution ?? '—'}</td>
        <td className={`py-3 text-right tnum font-medium ${Number(a.valueEur) < 0 ? 'text-negative' : ''}`}>
          {formatEur(a.valueEur)}
        </td>
        <td className={`py-3 text-right tnum ${a.gainPct !== null ? signClass(a.gainPct) : 'text-ink-faint'}`}>
          {a.gainAbs !== null && a.gainPct !== null ? (
            <div className="leading-tight">
              <div>
                {Number(a.gainAbs) >= 0 ? '+' : ''}
                {formatEur(a.gainAbs)}
              </div>
              <div className="text-xs opacity-80">{formatPct(a.gainPct)}</div>
              {a.openedAt && (
                <div className="text-[10px] text-ink-faint">
                  {t('accountsCol.since', { year: new Date(a.openedAt).getUTCFullYear() })}
                </div>
              )}
            </div>
          ) : (
            '—'
          )}
        </td>
        <td className="py-3 pr-5 pl-4 text-right">
          <div className="flex justify-end gap-0.5">
            {a.type === 'crypto_wallet' && (
              <IconBtn label={t('manager.actionSync')} onClick={() => syncMut.mutate(a.id)} disabled={syncMut.isPending}>
                <IconRefresh width={16} height={16} />
              </IconBtn>
            )}
            <IconBtn label={t('manager.actionEdit')} onClick={() => setToEdit(a)}>
              <IconEdit width={16} height={16} />
            </IconBtn>
            <IconBtn
              label={a.archived ? t('manager.actionUnarchive') : t('manager.actionArchive')}
              onClick={() => archiveMut.mutate({ id: a.id, archived: !a.archived })}
              disabled={archiveMut.isPending}
            >
              {a.archived ? <IconArchiveRestore width={16} height={16} /> : <IconArchive width={16} height={16} />}
            </IconBtn>
            <IconBtn label={t('manager.actionDelete')} danger onClick={() => setToDelete(a)}>
              <IconTrash width={16} height={16} />
            </IconBtn>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <Card className="animate-rise overflow-hidden !p-0">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h3 className="font-display text-lg tracking-tight">{t('manager.title')}</h3>
            <p className="text-xs text-ink-faint">{t('manager.subtitle')}</p>
          </div>
          <div className="flex items-center gap-4">
            {archivedCount > 0 && (
              <button
                onClick={() => setShowArchived((v) => !v)}
                className="text-xs text-ink-faint hover:text-ink"
              >
                {showArchived
                  ? t('dashAccounts.hideArchived', { count: archivedCount })
                  : t('dashAccounts.showArchived', { count: archivedCount })}
              </button>
            )}
            <div className="flex gap-1 rounded-full border border-line bg-surface p-0.5">
              <Chip active={!grouped} onClick={() => setGrouped(false)}>
                {t('manager.viewSplit')}
              </Chip>
              <Chip active={grouped} onClick={() => setGrouped(true)}>
                {t('manager.viewGrouped')}
              </Chip>
            </div>
            <span className="tnum text-sm font-medium">{formatEur(total)}</span>
          </div>
        </div>
        {isLoading ? (
          <div className="flex flex-col gap-3 px-5 py-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        ) : (accounts ?? []).length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-faint">{t('manager.empty')}</p>
        ) : (
          <>
            {grouped && assetTotal > 0 && (
              <CategoryDonut groups={groups} assetTotal={assetTotal} />
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[42rem] text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                    <SortHeader label={t('accountsCol.name')} col="name" sort={sort} onClick={toggleSort} className="pl-5 text-left" />
                    <SortHeader label={t('accountsCol.category')} col="category" sort={sort} onClick={toggleSort} className="text-left" />
                    <SortHeader label={t('accountsCol.institution')} col="institution" sort={sort} onClick={toggleSort} className="text-left" />
                    <SortHeader label={t('accountsCol.value')} col="valueEur" sort={sort} onClick={toggleSort} className="text-right" />
                    <SortHeader label={t('accountsCol.gain')} col="gainPct" sort={sort} onClick={toggleSort} className="text-right" />
                    <th className="py-2.5 pr-5 pl-4 text-right font-medium">{t('accountsCol.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {grouped
                    ? groups.map((g) => {
                        const share = assetTotal > 0 && g.total > 0 ? (g.total / assetTotal) * 100 : null;
                        return (
                          <Fragment key={g.key}>
                            <tr className="border-b border-line bg-surface-2/40">
                              <td colSpan={2} className="py-2.5 pl-5">
                                <span
                                  className="mr-2 inline-block h-2 w-2 rounded-full align-middle"
                                  style={{ background: CATEGORY_COLOR[g.key] ?? 'var(--c-other)' }}
                                />
                                <span className="font-medium">{g.label}</span>
                                {share !== null && (
                                  <span className="ml-2 text-xs text-ink-faint">{share.toFixed(0)} %</span>
                                )}
                              </td>
                              <td />
                              <td className="py-2.5 text-right tnum font-medium">{formatEur(g.total)}</td>
                              <td />
                              <td className="pr-5" />
                            </tr>
                            {g.accounts.map((a) => renderRow(a, true))}
                          </Fragment>
                        );
                      })
                    : sorted.map((a) => renderRow(a))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <div>
        <button
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border border-line-strong px-4 py-2.5 text-sm font-medium text-ink-soft hover:bg-surface-2 hover:text-ink"
        >
          <IconPlus width={16} height={16} />
          {showAdd ? t('manager.addToggleHide') : t('manager.addToggleShow')}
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
          title={t('deleteDialog.title')}
          body={
            <>
              <b className="text-ink">{toDelete.name}</b> {t('deleteDialog.bodySuffix')}
            </>
          }
          confirmLabel={deleteMut.isPending ? t('deleteDialog.deleting') : t('deleteDialog.confirm')}
          onCancel={() => setToDelete(null)}
          onConfirm={() => deleteMut.mutate(toDelete.id)}
          pending={deleteMut.isPending}
        />
      )}
    </div>
  );
}

/** Donut + legend of the account categories (asset shares), shown in grouped view. */
function CategoryDonut({
  groups,
  assetTotal,
}: {
  groups: { key: string; label: string; total: number }[];
  assetTotal: number;
}) {
  const data = groups
    .filter((g) => g.total > 0)
    .map((g) => ({ ...g, pct: (g.total / assetTotal) * 100 }));
  return (
    <div className="flex flex-wrap items-center gap-6 border-b border-line px-5 py-5">
      <div className="shrink-0">
        <ResponsiveContainer width={150} height={150}>
          <PieChart>
            <Pie
              data={data}
              dataKey="total"
              nameKey="label"
              innerRadius={46}
              outerRadius={72}
              paddingAngle={2}
              stroke="var(--surface)"
              strokeWidth={2}
              isAnimationActive={false}
            >
              {data.map((d) => (
                <Cell key={d.key} fill={CATEGORY_COLOR[d.key] ?? 'var(--c-other)'} />
              ))}
            </Pie>
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v: number, n) => [formatEur(v), n as string]} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="flex min-w-[220px] flex-1 flex-col gap-1.5">
        {data.map((d) => (
          <div key={d.key} className="flex items-center gap-2 text-sm">
            <span
              className="inline-block h-2 w-2 shrink-0 rounded-full"
              style={{ background: CATEGORY_COLOR[d.key] ?? 'var(--c-other)' }}
            />
            <span className="flex-1 truncate text-ink-soft">{d.label}</span>
            <span className="tnum text-ink-faint">{d.pct.toFixed(0)} %</span>
            <span className="w-28 text-right tnum font-medium">{formatEur(d.total)}</span>
          </div>
        ))}
      </div>
    </div>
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
  const { t } = useTranslation('wealth');
  const [name, setName] = useState(account.name);
  const [institution, setInstitution] = useState(account.institution ?? '');
  const [costBasis, setCostBasis] = useState(account.costBasis ?? '');
  const [openedAt, setOpenedAt] = useState(account.openedAt ?? '');
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: () =>
      api.patch(`/accounts/${account.id}`, {
        name,
        institution: institution || undefined,
        costBasis: costBasis === '' ? undefined : Number(costBasis),
        openedAt,
      }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-4 font-display text-lg tracking-tight">{t('editDialog.title')}</h3>
        <div className="flex flex-col gap-3">
          <TextField id="edit-name" label={t('editDialog.name')} value={name} onChange={(e) => setName(e.target.value)} />
          <TextField
            id="edit-inst"
            label={t('editDialog.institution')}
            value={institution}
            onChange={(e) => setInstitution(e.target.value)}
            placeholder={t('editDialog.institutionPlaceholder')}
          />
          <TextField
            id="edit-costbasis"
            type="number"
            step="0.01"
            label={t('editDialog.costBasis')}
            value={costBasis}
            onChange={(e) => setCostBasis(e.target.value)}
            placeholder={t('editDialog.costBasisPlaceholder')}
          />
          <TextField
            id="edit-openedat"
            type="date"
            label={t('editDialog.openedAt')}
            value={openedAt}
            onChange={(e) => setOpenedAt(e.target.value)}
          />
        </div>
        {error && <p className="mt-3 text-sm text-negative">{error}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={mut.isPending}>
            {t('cancel')}
          </Button>
          <Button onClick={() => mut.mutate()} disabled={!name.trim() || mut.isPending}>
            {mut.isPending ? t('editDialog.saving') : t('save')}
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
  const { t } = useTranslation('wealth');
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
            {t('cancel')}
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
  const { t } = useTranslation('wealth');
  const [error, setError] = useState<string | null>(null);
  const [chain, setChain] = useState<'BTC' | 'ETH'>('BTC');
  const mut = useMutation({
    mutationFn: (body: { name: string; chain: string; address: string }) =>
      api.post('/accounts', { ...body, type: 'crypto_wallet' }),
    onSuccess: () => {
      setError(null);
      onDone();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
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
      <h3 className="mb-4 font-display text-lg tracking-tight">{t('addCrypto.title')}</h3>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <TextField id="c-name" name="name" label={t('addCrypto.name')} placeholder={t('addCrypto.namePlaceholder')} required />
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
            {t('addCrypto.chain')}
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
          label={t('addCrypto.address')}
          placeholder="bc1… / 0x…"
          required
          spellCheck={false}
        />
        {error && <p className="text-sm text-negative">{error}</p>}
        <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
          {mut.isPending ? t('addCrypto.submitting') : t('addCrypto.submit')}
        </Button>
      </form>
    </Card>
  );
}

function AddManualCard({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation('wealth');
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
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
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
      <h3 className="mb-4 font-display text-lg tracking-tight">{t('addManual.title')}</h3>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <TextField id="m-name" name="name" label={t('addManual.name')} placeholder={t('addManual.namePlaceholder')} required />
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('addManual.type')}
            </span>
            <Select
              fullWidth
              value={type}
              onChange={setType}
              options={MANUAL_TYPES.map((mt) => ({ value: mt, label: ACCOUNT_TYPE_LABEL[mt] ?? mt }))}
            />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <TextField
            id="m-inst"
            name="institution"
            label={t('addManual.institution')}
            placeholder={t('addManual.institutionPlaceholder')}
          />
          <TextField
            id="m-bal"
            name="balance"
            type="number"
            step="0.01"
            label={type === 'loan' ? t('addManual.balanceLoan') : type === 'real_estate' ? t('addManual.balanceRealEstate') : t('addManual.balanceDefault')}
            placeholder="0.00"
          />
        </div>
        {type === 'loan' && (
          <p className="text-xs text-ink-faint">{t('addManual.loanNote')}</p>
        )}
        {error && <p className="text-sm text-negative">{error}</p>}
        <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
          {mut.isPending ? t('addManual.submitting') : t('addManual.submit')}
        </Button>
      </form>
    </Card>
  );
}

const INVESTMENT_TYPES = ['cto', 'pea', 'av'];

function AddEtfCard({ accounts, onDone }: { accounts: AccountRow[]; onDone: () => void }) {
  const { t } = useTranslation('wealth');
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
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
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
      <h3 className="mb-4 font-display text-lg tracking-tight">{t('addEtf.title')}</h3>
      {targets.length === 0 ? (
        <p className="text-sm text-ink-faint">{t('addEtf.noTarget')}</p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('addEtf.account')}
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
              label={t('addEtf.quantity')}
              placeholder="10"
              required
            />
            <TextField
              id="e-cost"
              name="cost"
              type="number"
              step="0.01"
              label={t('addEtf.costBasis')}
              placeholder="6000"
            />
          </div>
          <TextField
            id="e-fees"
            name="fees"
            type="number"
            step="0.01"
            label={t('addEtf.fees')}
            placeholder="0.00"
          />
          {error && <p className="text-sm text-negative">{error}</p>}
          <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
            {mut.isPending ? t('addEtf.submitting') : t('addEtf.submit')}
          </Button>
        </form>
      )}
    </Card>
  );
}
