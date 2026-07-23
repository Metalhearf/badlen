import { useState, type ChangeEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../auth/AuthProvider';
import { downloadBlob } from '../../lib/download';
import { Button, Card, TextField } from '../../components/ui';

export function ProfileCard() {
  const { t } = useTranslation('settings');
  const { user, refresh } = useAuth();
  const [username, setUsername] = useState(user?.username ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [firstName, setFirstName] = useState(user?.firstName ?? '');
  const [lastName, setLastName] = useState(user?.lastName ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: () => api.patch('/auth/me', { username, email, firstName, lastName }),
    onSuccess: async () => {
      setErr(null);
      await refresh();
      setMsg(t('profile.saved'));
    },
    onError: (e) => {
      setMsg(null);
      setErr(e instanceof ApiError ? e.message : t('common.failure'));
    },
  });

  const dirty =
    username !== user?.username ||
    email !== user?.email ||
    firstName !== (user?.firstName ?? '') ||
    lastName !== (user?.lastName ?? '');

  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">{t('profile.title')}</h3>
      <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
        <TextField id="p-first" label={t('profile.firstName')} value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" />
        <TextField id="p-last" label={t('profile.lastName')} value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="family-name" />
        <TextField id="p-username" label={t('profile.username')} value={username} onChange={(e) => setUsername(e.target.value)} spellCheck={false} />
        <TextField id="p-email" label={t('profile.email')} type="email" value={email} onChange={(e) => setEmail(e.target.value)} spellCheck={false} />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button onClick={() => mut.mutate()} disabled={!dirty || mut.isPending}>
          {mut.isPending ? '…' : t('profile.save')}
        </Button>
        {msg && <span className="text-sm text-positive">{msg}</span>}
        {err && <span className="text-sm text-negative">{err}</span>}
      </div>
    </Card>
  );
}

export function PasswordCard() {
  const { t } = useTranslation('settings');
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
      setMsg(t('password.changed'));
    },
    onError: (e) => {
      setMsg(null);
      setErr(e instanceof ApiError ? e.message : t('common.failure'));
    },
  });

  const mismatch = confirm.length > 0 && next !== confirm;
  const canSubmit = current.length > 0 && next.length >= 10 && next === confirm && !mut.isPending;

  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">{t('password.title')}</h3>
      <div className="grid grid-cols-3 gap-4 max-sm:grid-cols-1">
        <TextField id="pw-cur" label={t('password.current')} type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        <TextField id="pw-new" label={t('password.new')} type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        <TextField id="pw-cfm" label={t('password.confirm')} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button onClick={() => mut.mutate()} disabled={!canSubmit}>
          {mut.isPending ? '…' : t('password.submit')}
        </Button>
        {mismatch && <span className="text-sm text-negative">{t('password.mismatch')}</span>}
        {msg && <span className="text-sm text-positive">{msg}</span>}
        {err && <span className="text-sm text-negative">{err}</span>}
      </div>
    </Card>
  );
}

export function DataCard() {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function exportData() {
    setError(null);
    try {
      const data = await api.get<unknown>('/data/export?scope=personal');
      // Full timestamp (YYYY-MM-DD_HH-MM-SS) so we do not overwrite an export from the same day.
      const filename = `badlen-export-${new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-')}.json`;
      downloadBlob(filename, JSON.stringify(data, null, 2), 'application/json');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('data.exportFailed'));
    }
  }

  const importMut = useMutation({
    mutationFn: (data: unknown) =>
      api.post<Record<string, number>>('/data/import', data as Record<string, unknown>),
    onSuccess: (r) => {
      setResult(
        t('data.imported', {
          accounts: r.accounts,
          holdings: r.holdings,
          balances: r.balances,
          transactions: r.transactions,
          categories: r.categories,
        }),
      );
      void qc.invalidateQueries();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('data.importFailed')),
  });

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    setError(null);
    setResult(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      importMut.mutate(JSON.parse(await file.text()));
    } catch {
      setError(t('data.invalidJson'));
    }
    e.target.value = '';
  }

  return (
    <Card className="animate-rise">
      <h3 className="font-display text-lg tracking-tight">{t('data.title')}</h3>
      <p className="mt-1 max-w-prose text-sm text-ink-soft">{t('data.description')}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={exportData}>{t('data.export')}</Button>
        <label className="cursor-pointer text-sm text-ink-soft">
          <span className="rounded-[var(--radius-sm)] border border-line-strong px-4 py-2.5 hover:bg-surface-2">
            {importMut.isPending ? t('data.importing') : t('data.import')}
          </span>
          <input type="file" accept=".json" onChange={onFile} className="hidden" />
        </label>
      </div>
      {result && <p className="mt-3 text-sm text-positive">{result}</p>}
      {error && <p className="mt-3 text-sm text-negative">{error}</p>}
    </Card>
  );
}

// Danger zone: permanently delete the account. Guarded by a backup prompt, the
// password and a typed username confirmation. Disabled for the demo account.
export function DangerZoneCard() {
  const { t } = useTranslation('settings');
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmName, setConfirmName] = useState('');
  const [backedUp, setBackedUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isDemo = user?.isDemo ?? false;

  async function downloadBackup() {
    setError(null);
    try {
      const data = await api.get<unknown>('/data/export?scope=full');
      const stamp = new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
      downloadBlob(`badlen-backup-${stamp}.json`, JSON.stringify(data, null, 2), 'application/json');
      setBackedUp(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('common.failure'));
    }
  }

  const del = useMutation({
    mutationFn: () => api.del('/auth/me', { password }),
    onSuccess: async () => {
      await logout();
      navigate('/connexion', { replace: true });
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common.failure')),
  });

  const canDelete = password.length > 0 && confirmName === user?.username && !del.isPending;

  function close() {
    setOpen(false);
    setPassword('');
    setConfirmName('');
    setError(null);
  }

  return (
    <Card className="animate-rise border-negative/40">
      <h3 className="font-display text-lg tracking-tight text-negative">{t('danger.title')}</h3>
      <p className="mt-1 max-w-prose text-sm text-ink-soft">{t('danger.description')}</p>
      {isDemo ? (
        <p className="mt-4 text-sm text-ink-faint">{t('danger.demoBlocked')}</p>
      ) : (
        <div className="mt-4">
          <button
            onClick={() => setOpen(true)}
            className="rounded-[var(--radius-sm)] border border-negative/50 px-4 py-2.5 text-sm font-medium text-negative hover:bg-negative/10"
          >
            {t('danger.delete')}
          </button>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={close}>
          <div
            className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-lg tracking-tight text-negative">{t('danger.confirmTitle')}</h3>
            <p className="mt-2 text-sm text-ink-soft">{t('danger.confirmBody')}</p>

            {/* Step 1: offer a full backup first. */}
            <button
              onClick={downloadBackup}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-line-strong px-4 py-2.5 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink"
            >
              {backedUp ? t('danger.backedUp') : t('danger.backup')}
            </button>

            {/* Step 2: password + typed username. */}
            <div className="mt-4 flex flex-col gap-3">
              <TextField
                id="del-pw"
                type="password"
                label={t('danger.passwordLabel')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
              <TextField
                id="del-confirm"
                label={t('danger.confirmLabel', { username: user?.username ?? '' })}
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                spellCheck={false}
                autoComplete="off"
              />
            </div>

            {error && <p className="mt-3 text-sm text-negative">{error}</p>}

            <div className="mt-5 flex justify-end gap-3">
              <Button variant="outline" onClick={close} disabled={del.isPending}>
                {t('danger.cancel')}
              </Button>
              <button
                onClick={() => del.mutate()}
                disabled={!canDelete}
                className="rounded-[var(--radius-sm)] bg-negative px-4 py-2.5 text-sm font-medium text-paper hover:opacity-90 disabled:opacity-40"
              >
                {del.isPending ? '…' : t('danger.confirmDelete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
