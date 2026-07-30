import { Fragment, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { AssetClass } from '@badlen/shared';
import { api, ApiError } from '../lib/api';
import { Button, Card, Chip, DateField, Select, TextField, Skeleton } from './ui';
import { formatEur, formatPct, signClass } from '../lib/format';
import { Money } from '../lib/privacy';
import { accountTypeLabel, CATEGORY_COLOR } from '../lib/assetClasses';
import { usePersistentState } from '../lib/usePersistentState';
import {
  IconRefresh,
  IconArchive,
  IconArchiveRestore,
  IconTrash,
  IconEdit,
  IconPlus,
  IconCaretUp,
} from './icons';
import {
  useAccountSort,
  SortHeader,
  AccountColorDot,
  ArchivedBadge,
  accountCategory,
} from './accountsTable';

export interface AccountRow {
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
  realEstateKind: string | null;
  areaSqm: number | null;
  address: string | null;
  builtYear: number | null;
}

// Stored `realEstateKind` values, not identifiers: they live in the database.
const REAL_ESTATE_KINDS = [
  'residence_principale',
  'residence_secondaire',
  'locatif',
  'lmnp',
  'scpi',
  'autre',
];

// Account types that hold lines, mapped to the slug of the /ajouter sub-page that
// adds one. The slugs are user-visible URL, so they stay French on purpose.
const LINE_FORM: Record<string, string> = {
  pea: 'titres',
  av: 'titres',
  cto: 'titres',
  crypto_wallet: 'crypto',
};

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

  const [grouped, setGrouped] = usePersistentState('badlen:accounts:grouped', true);
  // Per-category collapse state in the grouped view (persisted).
  const [groupCollapsed, setGroupCollapsed] = usePersistentState<Record<string, boolean>>(
    'badlen:accounts:groupCollapsed',
    {},
  );

  // Groups by account category (for the grouped view + the category donut).
  const groups = useMemo(() => {
    const map = new Map<
      string,
      { key: string; label: string; total: number; accounts: AccountRow[] }
    >();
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
    const typeLabel = accountTypeLabel(a.type);
    const showType = typeLabel.toLowerCase() !== a.name.toLowerCase();
    return (
      <tr
        key={a.id}
        className={`border-b border-line last:border-0 hover:bg-surface-2 ${a.archived ? 'opacity-55' : ''}`}
      >
        <td className={inGroup ? 'py-3 pl-12' : 'py-3 pl-5'}>
          {/* Nested rows get a faint guide line to tie them to their category header. */}
          {inGroup && (
            <span className="mr-3 inline-block h-3.5 w-px translate-y-0.5 bg-line align-middle" />
          )}
          <AccountColorDot assetClass={a.assetClass} />
          <span className="font-medium">{a.name}</span>
          {!inGroup && showType && <span className="ml-2 text-xs text-ink-faint">{typeLabel}</span>}
          {a.archived && <ArchivedBadge />}
        </td>
        {/* Grouped: the group header owns the category, so show the finer account type here. */}
        <td className="py-3 text-ink-soft">
          {inGroup ? typeLabel : accountCategory(a.type).label}
        </td>
        <td className="py-3 text-ink-faint">{a.institution ?? '—'}</td>
        <td
          className={`py-3 text-right tnum font-medium ${Number(a.valueEur) < 0 ? 'text-negative' : ''}`}
        >
          <Money>{formatEur(a.valueEur)}</Money>
        </td>
        <td
          className={`py-3 text-right tnum ${a.gainPct !== null ? signClass(a.gainPct) : 'text-ink-faint'}`}
        >
          {a.gainAbs !== null && a.gainPct !== null ? (
            <div className="leading-tight">
              <div>
                {Number(a.gainAbs) >= 0 ? '+' : ''}
                <Money>{formatEur(a.gainAbs)}</Money>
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
            {/* Containers get a direct route to their own "add a line" form. */}
            {LINE_FORM[a.type] && !a.archived && (
              <Link
                to={`/ajouter/${LINE_FORM[a.type]}?account=${a.id}`}
                aria-label={t('manager.actionAddLine')}
                title={t('manager.actionAddLine')}
                className="rounded p-2 text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
              >
                <IconPlus width={16} height={16} />
              </Link>
            )}
            {a.type === 'crypto_wallet' && (
              <IconBtn
                label={t('manager.actionSync')}
                onClick={() => syncMut.mutate(a.id)}
                disabled={syncMut.isPending}
              >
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
              {a.archived ? (
                <IconArchiveRestore width={16} height={16} />
              ) : (
                <IconArchive width={16} height={16} />
              )}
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
              <Chip active={grouped} onClick={() => setGrouped(true)}>
                {t('manager.viewGrouped')}
              </Chip>
              <Chip active={!grouped} onClick={() => setGrouped(false)}>
                {t('manager.viewSplit')}
              </Chip>
            </div>
            <span className="tnum text-sm font-medium">
              <Money>{formatEur(total)}</Money>
            </span>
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
            <div className="overflow-x-auto">
              <table className="w-full min-w-[42rem] text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                    <SortHeader
                      label={t('accountsCol.name')}
                      col="name"
                      sort={sort}
                      onClick={toggleSort}
                      className="pl-5 text-left"
                    />
                    <SortHeader
                      label={t('accountsCol.category')}
                      col="category"
                      sort={sort}
                      onClick={toggleSort}
                      className="text-left"
                    />
                    <SortHeader
                      label={t('accountsCol.institution')}
                      col="institution"
                      sort={sort}
                      onClick={toggleSort}
                      className="text-left"
                    />
                    <SortHeader
                      label={t('accountsCol.value')}
                      col="valueEur"
                      sort={sort}
                      onClick={toggleSort}
                      className="text-right"
                    />
                    <SortHeader
                      label={t('accountsCol.gain')}
                      col="gainPct"
                      sort={sort}
                      onClick={toggleSort}
                      className="text-right"
                    />
                    <th className="py-2.5 pr-5 pl-4 text-right font-medium">
                      {t('accountsCol.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {grouped
                    ? groups.map((g) => {
                        const share =
                          assetTotal > 0 && g.total > 0 ? (g.total / assetTotal) * 100 : null;
                        const color = CATEGORY_COLOR[g.key] ?? 'var(--c-other)';
                        const open = !(groupCollapsed[g.key] ?? false);
                        return (
                          <Fragment key={g.key}>
                            <tr
                              className="cursor-pointer border-b border-line hover:bg-surface-2"
                              onClick={() =>
                                setGroupCollapsed((p) => ({ ...p, [g.key]: !(p[g.key] ?? false) }))
                              }
                            >
                              <td colSpan={2} className="py-2.5 pl-5">
                                <div className="flex items-center gap-3">
                                  <CategoryRing pct={share} color={color} />
                                  <span className="font-medium">{g.label}</span>
                                  <IconCaretUp
                                    width={13}
                                    height={13}
                                    className={`text-ink-faint transition-transform ${open ? '' : 'rotate-180'}`}
                                  />
                                  {!open && (
                                    <span className="text-xs text-ink-faint">
                                      {g.accounts.length}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td />
                              <td className="py-2.5 text-right tnum font-medium">
                                <Money>{formatEur(g.total)}</Money>
                              </td>
                              <td />
                              <td className="pr-5" />
                            </tr>
                            {open && g.accounts.map((a) => renderRow(a, true))}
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

      <Link
        to="/ajouter"
        className="inline-flex items-center gap-2 self-start rounded-[var(--radius-sm)] border border-line-strong px-4 py-2.5 text-sm font-medium text-ink-soft hover:bg-surface-2 hover:text-ink"
      >
        <IconPlus width={16} height={16} />
        {t('manager.addToggleShow')}
      </Link>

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
          confirmLabel={
            deleteMut.isPending ? t('deleteDialog.deleting') : t('deleteDialog.confirm')
          }
          onCancel={() => setToDelete(null)}
          onConfirm={() => deleteMut.mutate(toDelete.id)}
          pending={deleteMut.isPending}
        />
      )}
    </div>
  );
}

/**
 * Small hollow donut for a category group header: the ring fills to the
 * category's share of assets, with the percentage in the centre. Pure CSS
 * (conic-gradient), no chart lib. `pct` null (e.g. a debt) shows a plain dot.
 */
function CategoryRing({ pct, color }: { pct: number | null; color: string }) {
  if (pct === null) {
    return <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: color }} />;
  }
  return (
    <span
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full"
      style={{ background: `conic-gradient(${color} ${pct}%, var(--surface-2) ${pct}%)` }}
    >
      <span className="grid h-[26px] w-[26px] place-items-center rounded-full bg-surface text-[10px] font-semibold tabular-nums text-ink">
        {Math.round(pct)}
      </span>
    </span>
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
  const { t: tRe } = useTranslation('realEstate');
  const isRealEstate = account.type === 'real_estate';
  // Cost basis and a fiscal opening date only make sense for invested accounts.
  // On livrets, loans or cash they are meaningless and editing them risks desync.
  const showCostBasis = ['pea', 'av', 'cto', 'crowdlending'].includes(account.type);
  const showOpenedAt = account.type === 'pea' || account.type === 'av';
  // Physical/collectible assets are revalued by hand: expose a current-value field.
  const isObject = account.type === 'object';
  const [name, setName] = useState(account.name);
  const [institution, setInstitution] = useState(account.institution ?? '');
  const [costBasis, setCostBasis] = useState(account.costBasis ?? '');
  const [openedAt, setOpenedAt] = useState(account.openedAt ?? '');
  const [currentValue, setCurrentValue] = useState(isObject ? (account.valueEur ?? '') : '');
  const [kind, setKind] = useState(account.realEstateKind ?? '');
  const [area, setArea] = useState(account.areaSqm != null ? String(account.areaSqm) : '');
  const [address, setAddress] = useState(account.address ?? '');
  const [builtYear, setBuiltYear] = useState(
    account.builtYear != null ? String(account.builtYear) : '',
  );
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => {
      await api.patch(`/accounts/${account.id}`, {
        name,
        institution: institution || undefined,
        ...(showCostBasis ? { costBasis: costBasis === '' ? undefined : Number(costBasis) } : {}),
        ...(showOpenedAt ? { openedAt } : {}),
        ...(isRealEstate
          ? {
              realEstateKind: kind,
              address,
              areaSqm: area === '' ? undefined : Number(area),
              builtYear: builtYear === '' ? undefined : Number(builtYear),
            }
          : {}),
      });
      if (isObject && currentValue !== '' && !Number.isNaN(Number(currentValue))) {
        await api.post(`/accounts/${account.id}/balance`, { balance: Number(currentValue) });
      }
    },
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
          <TextField
            id="edit-name"
            label={t('editDialog.name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <TextField
            id="edit-inst"
            label={t('editDialog.institution')}
            value={institution}
            onChange={(e) => setInstitution(e.target.value)}
            placeholder={t('editDialog.institutionPlaceholder')}
          />
          {showCostBasis && (
            <TextField
              id="edit-costbasis"
              type="number"
              step="0.01"
              label={t('editDialog.costBasis')}
              value={costBasis}
              onChange={(e) => setCostBasis(e.target.value)}
              placeholder={t('editDialog.costBasisPlaceholder')}
            />
          )}
          {showOpenedAt && (
            <DateField
              id="edit-openedat"
              label={t('editDialog.openedAt')}
              value={openedAt}
              onChange={setOpenedAt}
            />
          )}
          {isObject && (
            <TextField
              id="edit-value"
              type="number"
              step="0.01"
              label={t('editDialog.currentValue')}
              value={currentValue}
              onChange={(e) => setCurrentValue(e.target.value)}
              placeholder="0.00"
            />
          )}
          {isRealEstate && (
            <>
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="text-ink-soft">{tRe('form.kind')}</span>
                <Select
                  fullWidth
                  value={kind}
                  onChange={setKind}
                  options={[
                    { value: '', label: tRe('form.kindNone') },
                    ...REAL_ESTATE_KINDS.map((k) => ({ value: k, label: tRe(`kind.${k}`) })),
                  ]}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  id="edit-area"
                  type="number"
                  label={tRe('form.area')}
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                />
                <TextField
                  id="edit-builtyear"
                  type="number"
                  label={tRe('form.builtYear')}
                  value={builtYear}
                  onChange={(e) => setBuiltYear(e.target.value)}
                />
              </div>
              <TextField
                id="edit-address"
                label={tRe('form.address')}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </>
          )}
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
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onCancel}>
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

/** Target-account picker shared by the "add a line" forms. A line always lands
 * in an existing container, so the account comes first, before the line itself. */
function TargetAccountField({
  id,
  accounts,
  value,
  onChange,
}: {
  id: string;
  accounts: AccountRow[];
  value: string;
  onChange: (v: string) => void;
}) {
  const { t } = useTranslation('wealth');
  return (
    <label className="block" htmlFor={id}>
      <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
        {t('addLine.targetAccount')}
      </span>
      <Select
        fullWidth
        value={value}
        onChange={onChange}
        options={accounts.map((a) => ({
          value: a.id,
          label: a.institution ? `${a.name} — ${a.institution}` : a.name,
        }))}
      />
    </label>
  );
}

/** Shown when no container of the right kind exists yet: a line has nowhere to
 * go, so we point at the account types that can hold it instead of dead-ending. */
function NoTargetNotice({
  message,
  links,
}: {
  message: string;
  links: { to: string; label: string }[];
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink-soft">{message}</p>
      <div className="flex flex-wrap gap-2">
        {links.map((l) => (
          <Link
            key={l.to}
            to={l.to}
            className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border border-line-strong px-3 py-2 text-sm font-medium text-ink-soft hover:bg-surface-2 hover:text-ink"
          >
            <IconPlus width={15} height={15} />
            {l.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

/** Open a crypto container: either a watched on-chain address (BTC/ETH, synced
 * automatically) or a plain manual wallet (Ledger, an exchange…) you fill by hand. */
export function AddCryptoWalletCard({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation('wealth');
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'manual' | 'address'>('manual');
  const [chain, setChain] = useState<'BTC' | 'ETH'>('BTC');

  const mut = useMutation({
    mutationFn: (body: { name: string; institution?: string; address?: string }) =>
      api.post<{ id: string }>('/accounts', {
        name: body.name,
        type: 'crypto_wallet',
        institution: body.institution || undefined,
        ...(mode === 'address' ? { chain, address: body.address } : {}),
      }),
    onSuccess: (account) => {
      setError(null);
      onDone();
      // A watched address syncs its own lines; a manual wallet still needs them.
      navigate(mode === 'address' ? '/patrimoine' : `/ajouter/crypto?account=${account.id}`);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    mut.mutate({
      name: String(f.get('name')),
      institution: String(f.get('institution') ?? ''),
      address: String(f.get('address') ?? '').trim(),
    });
  }

  return (
    <Card className="animate-rise">
      {/* The page heading already names this form, so the card leads with the choice. */}
      <div className="mb-4 flex w-fit gap-1 rounded-full border border-line bg-surface p-0.5">
        <Chip active={mode === 'manual'} onClick={() => setMode('manual')}>
          {t('addCryptoWallet.modeManual')}
        </Chip>
        <Chip active={mode === 'address'} onClick={() => setMode('address')}>
          {t('addCryptoWallet.modeAddress')}
        </Chip>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <TextField
            id="cw-name"
            name="name"
            label={t('addCryptoWallet.name')}
            placeholder={t('addCryptoWallet.namePlaceholder')}
            required
          />
          <TextField
            id="cw-inst"
            name="institution"
            label={t('addCryptoWallet.institution')}
            placeholder={t('addCryptoWallet.institutionPlaceholder')}
          />
        </div>
        {mode === 'address' && (
          <div className="grid grid-cols-[8rem_1fr] gap-3 max-sm:grid-cols-1">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('addCryptoWallet.chain')}
              </span>
              <Select
                fullWidth
                value={chain}
                onChange={(v) => setChain(v as 'BTC' | 'ETH')}
                options={[
                  { value: 'BTC', label: 'Bitcoin' },
                  { value: 'ETH', label: 'Ethereum' },
                ]}
              />
            </label>
            <TextField
              id="cw-address"
              name="address"
              label={t('addCryptoWallet.address')}
              placeholder={chain === 'BTC' ? 'bc1…' : '0x…'}
              required
              spellCheck={false}
            />
          </div>
        )}
        {error && <p className="text-sm text-negative">{error}</p>}
        <p className="text-xs text-ink-faint">
          {mode === 'address' ? t('addCryptoWallet.addressHint') : t('addCryptoWallet.manualHint')}
        </p>
        <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
          {mut.isPending ? t('addCryptoWallet.submitting') : t('addCryptoWallet.submit')}
        </Button>
      </form>
    </Card>
  );
}

/** Add a coin line (ticker + quantity) inside an existing crypto container.
 * The wallet is the account; the coins are its lines, like funds in a PEA. */
export function AddCryptoCard({
  accounts,
  onDone,
  presetAccountId,
}: {
  accounts: AccountRow[];
  onDone: () => void;
  presetAccountId?: string;
}) {
  const { t } = useTranslation('wealth');
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [accountId, setAccountId] = useState(presetAccountId ?? '');
  const targets = accounts.filter((a) => a.type === 'crypto_wallet' && !a.archived);
  const acctId = accountId || targets[0]?.id || '';

  const mut = useMutation({
    mutationFn: (body: { symbol: string; quantity: number; costBasis?: number }) =>
      api.post(`/accounts/${acctId}/crypto-holding`, {
        symbol: body.symbol,
        quantity: body.quantity,
        costBasis: body.costBasis,
      }),
    onSuccess: (_res, body) => {
      setError(null);
      setAdded(body.symbol.toUpperCase());
      onDone();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const costRaw = Number(f.get('cost'));
    mut.mutate({
      symbol: String(f.get('symbol')).trim(),
      quantity: Number(f.get('quantity')),
      costBasis: Number.isNaN(costRaw) || costRaw === 0 ? undefined : costRaw,
    });
    e.currentTarget.reset();
  }

  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">{t('addCrypto.title')}</h3>
      {targets.length === 0 ? (
        <NoTargetNotice
          message={t('addCrypto.noTarget')}
          links={[{ to: '/ajouter/crypto-wallet', label: t('add.tiles.cryptoWallet.title') }]}
        />
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <TargetAccountField
            id="c-account"
            accounts={targets}
            value={acctId}
            onChange={setAccountId}
          />
          <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-1">
            <TextField
              id="c-symbol"
              name="symbol"
              label={t('addCrypto.symbol')}
              placeholder="BTC, ETH, SOL, ADA…"
              required
              spellCheck={false}
            />
            <TextField
              id="c-qty"
              name="quantity"
              type="number"
              step="any"
              label={t('addCrypto.quantity')}
              placeholder="0"
              required
            />
            <TextField
              id="c-cost"
              name="cost"
              type="number"
              step="0.01"
              label={t('addCrypto.costBasis')}
              placeholder="0.00"
            />
          </div>
          {error && <p className="text-sm text-negative">{error}</p>}
          {added && !error && (
            <p className="text-sm text-brand">{t('addLine.added', { name: added })}</p>
          )}
          <p className="text-xs text-ink-faint">{t('addCrypto.tickerHint')}</p>
          <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
            {mut.isPending ? t('addCrypto.submitting') : t('addCrypto.submit')}
          </Button>
        </form>
      )}
    </Card>
  );
}

export function AddManualCard({ onDone, presetType }: { onDone: () => void; presetType?: string }) {
  const { t } = useTranslation('wealth');
  const [error, setError] = useState<string | null>(null);
  // When a category preselects the type (from the add hub), lock it and hide the picker.
  const [type, setType] = useState(presetType ?? 'checking');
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
          <TextField
            id="m-name"
            name="name"
            label={t('addManual.name')}
            placeholder={t('addManual.namePlaceholder')}
            required
          />
          {!presetType && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('addManual.type')}
              </span>
              <Select
                fullWidth
                value={type}
                onChange={setType}
                options={MANUAL_TYPES.map((mt) => ({
                  value: mt,
                  label: accountTypeLabel(mt),
                }))}
              />
            </label>
          )}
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
            label={
              type === 'loan'
                ? t('addManual.balanceLoan')
                : type === 'real_estate'
                  ? t('addManual.balanceRealEstate')
                  : t('addManual.balanceDefault')
            }
            placeholder="0.00"
          />
        </div>
        {type === 'loan' && <p className="text-xs text-ink-faint">{t('addManual.loanNote')}</p>}
        {error && <p className="text-sm text-negative">{error}</p>}
        <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
          {mut.isPending ? t('addManual.submitting') : t('addManual.submit')}
        </Button>
      </form>
    </Card>
  );
}

// Stored `details.category` values, not identifiers: they live in the database.
const OBJECT_CATEGORIES = ['metaux', 'montres', 'art', 'collection', 'vehicule', 'autre'];

/** Add a physical/collectible asset (gold, watches, cards...) as a manual account.
 * Value = quantity x estimated unit value, entered by hand and revised any time. */
export function AddObjectCard({
  onDone,
  presetCategory,
}: {
  onDone: () => void;
  presetCategory?: string;
}) {
  const { t } = useTranslation('wealth');
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState(presetCategory ?? 'metaux');
  const [purchaseDate, setPurchaseDate] = useState('');
  const mut = useMutation({
    mutationFn: async (body: {
      name: string;
      quantity: number;
      unitValue: number;
      purchasePrice?: number;
      note?: string;
    }) => {
      const account = await api.post<{ id: string }>('/accounts', {
        name: body.name,
        type: 'object',
      });
      await api.patch(`/accounts/${account.id}`, {
        details: {
          category,
          quantity: body.quantity,
          unitValue: body.unitValue,
          ...(body.note ? { note: body.note } : {}),
        },
        ...(body.purchasePrice !== undefined ? { costBasis: body.purchasePrice } : {}),
        ...(purchaseDate ? { openedAt: purchaseDate } : {}),
      });
      await api.post(`/accounts/${account.id}/balance`, {
        balance: body.quantity * body.unitValue,
      });
    },
    onSuccess: () => {
      setError(null);
      setPurchaseDate('');
      onDone();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const purchasePrice = Number(f.get('purchasePrice'));
    mut.mutate({
      name: String(f.get('name')),
      quantity: Number(f.get('quantity')) || 1,
      unitValue: Number(f.get('unitValue')) || 0,
      purchasePrice:
        f.get('purchasePrice') && !Number.isNaN(purchasePrice) ? purchasePrice : undefined,
      note: String(f.get('note') ?? '') || undefined,
    });
    e.currentTarget.reset();
  }

  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">
        {t(`add.tiles.${presetCategory === 'metaux' ? 'metals' : 'exotic'}.title`)}
      </h3>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <TextField
            id="o-name"
            name="name"
            label={t('add.addObject.name')}
            placeholder={t('add.addObject.namePlaceholder')}
            required
          />
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('add.addObject.category')}
            </span>
            <Select
              fullWidth
              value={category}
              onChange={setCategory}
              options={OBJECT_CATEGORIES.map((c) => ({
                value: c,
                label: t(`add.addObject.cat.${c}`),
              }))}
            />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <TextField
            id="o-qty"
            name="quantity"
            type="number"
            step="any"
            label={t('add.addObject.quantity')}
            placeholder="1"
            defaultValue="1"
          />
          <TextField
            id="o-unit"
            name="unitValue"
            type="number"
            step="0.01"
            label={t('add.addObject.unitValue')}
            placeholder={t('add.addObject.unitValuePlaceholder')}
            required
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <TextField
            id="o-buy"
            name="purchasePrice"
            type="number"
            step="0.01"
            label={t('add.addObject.purchasePrice')}
            placeholder="0.00"
          />
          <DateField
            id="o-date"
            label={t('add.addObject.purchaseDate')}
            value={purchaseDate}
            onChange={setPurchaseDate}
          />
        </div>
        <TextField
          id="o-note"
          name="note"
          label={t('add.addObject.note')}
          placeholder={t('add.addObject.notePlaceholder')}
        />
        {error && <p className="text-sm text-negative">{error}</p>}
        <p className="text-xs text-ink-faint">{t('add.addObject.hint')}</p>
        <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
          {t('add.addObject.submit')}
        </Button>
      </form>
    </Card>
  );
}

const INVESTMENT_TYPES = ['cto', 'pea', 'av'];

export function AddEtfCard({
  accounts,
  onDone,
  presetAccountId,
}: {
  accounts: AccountRow[];
  onDone: () => void;
  presetAccountId?: string;
}) {
  const { t } = useTranslation('wealth');
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [accountId, setAccountId] = useState(presetAccountId ?? '');
  const targets = accounts.filter((a) => INVESTMENT_TYPES.includes(a.type) && !a.archived);

  const mut = useMutation({
    mutationFn: (body: {
      accountId: string;
      isin: string;
      quantity: number;
      costBasis?: number;
      feesTotal?: number;
      ter?: number;
    }) =>
      api.post(`/accounts/${body.accountId}/holdings`, {
        isin: body.isin,
        quantity: body.quantity,
        costBasis: body.costBasis,
        feesTotal: body.feesTotal,
        ter: body.ter,
      }),
    onSuccess: (_res, body) => {
      setError(null);
      setAdded(body.isin);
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
    const terRaw = Number(f.get('ter'));
    mut.mutate({
      accountId: acctId,
      isin: String(f.get('isin')).trim().toUpperCase(),
      quantity: Number(f.get('quantity')),
      costBasis: Number.isNaN(costRaw) || costRaw === 0 ? undefined : costRaw,
      feesTotal: Number.isNaN(feesRaw) || feesRaw === 0 ? undefined : feesRaw,
      ter: f.get('ter') && !Number.isNaN(terRaw) ? terRaw : undefined,
    });
    e.currentTarget.reset();
  }

  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">{t('addEtf.title')}</h3>
      {targets.length === 0 ? (
        <NoTargetNotice
          message={t('addEtf.noTarget')}
          links={[
            { to: '/ajouter/pea', label: t('add.tiles.pea.title') },
            { to: '/ajouter/cto', label: t('add.tiles.cto.title') },
            { to: '/ajouter/av', label: t('add.tiles.av.title') },
          ]}
        />
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <TargetAccountField
            id="e-account"
            accounts={targets}
            value={acctId}
            onChange={setAccountId}
          />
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
          <div className="grid grid-cols-2 gap-3">
            <TextField
              id="e-fees"
              name="fees"
              type="number"
              step="0.01"
              label={t('addEtf.fees')}
              placeholder="0.00"
            />
            <TextField
              id="e-ter"
              name="ter"
              type="number"
              step="0.01"
              label={t('addEtf.ter')}
              placeholder="0.20"
            />
          </div>
          {error && <p className="text-sm text-negative">{error}</p>}
          {added && !error && (
            <p className="text-sm text-brand">{t('addLine.added', { name: added })}</p>
          )}
          <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
            {mut.isPending ? t('addEtf.submitting') : t('addEtf.submit')}
          </Button>
        </form>
      )}
    </Card>
  );
}
