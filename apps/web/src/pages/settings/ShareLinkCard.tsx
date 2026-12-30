import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  SHARE_CHARTS,
  SHARE_DAYS,
  SHARE_DEFAULT_CHARTS,
  SHARE_DEFAULT_DAYS,
  SHARE_MODES,
  type ShareChart,
  type ShareMode,
} from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { useAuth } from '../../auth/AuthProvider';
import { formatDate } from '../../lib/preferences';
import { copyText } from '../../lib/clipboard';
import { Button, Card, Refusal, TextField } from '../../components/ui';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { LoadError } from '../../components/LoadError';
import { ConfirmDeleteDialog } from '../../components/ConfirmDeleteDialog';
import { DemoLock } from '../../components/DemoLock';

interface ShareLinkInfo {
  id: string;
  note: string;
  charts: ShareChart[];
  mode: ShareMode;
  code: string | null;
  token: string | null;
  unreadable: boolean;
  expiresAt: string;
  openCount: number;
  lastOpenedAt: string | null;
}

const shareAddress = (token: string) => `${window.location.origin}/lien#${token}`;

const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

/**
 * "Share a read-only link": chosen charts of the estate, for someone who may have no
 * account. A sent link is never edited: its charts are what the person was promised, so
 * changing them means revoking the link and creating another.
 */
export function ShareLinkCard() {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();
  const { user } = useAuth();
  const isDemo = user?.isDemo ?? false;
  const {
    data: links,
    isError: failed,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: qk.shareLinks(),
    queryFn: () => api.get<ShareLinkInfo[]>('/share-links'),
  });

  const [creating, setCreating] = useState(false);
  const [note, setNote] = useState('');
  const [charts, setCharts] = useState<ShareChart[]>([...SHARE_DEFAULT_CHARTS]);
  const [mode, setMode] = useState<ShareMode>('proportions');
  const [days, setDays] = useState<number>(SHARE_DEFAULT_DAYS);
  const [useCode, setUseCode] = useState(true);
  const [password, setPassword] = useState('');
  const [chartsMissing, setChartsMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, refused] = useRefusalFocus();
  const [copied, setCopied] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<ShareLinkInfo | null>(null);

  const invalidate = () => qc.invalidateQueries({ queryKey: qk.shareLinks() });

  const create = useMutation({
    mutationFn: () =>
      api.post<ShareLinkInfo>('/share-links', {
        password,
        note: note.trim(),
        charts,
        mode,
        days,
        useCode,
      }),
    onSuccess: (made) => {
      setFresh(made.id);
      setCreating(false);
      setNote('');
      setPassword('');
      setError(null);
      void invalidate();
    },
    onError: (e) => {
      setError(e instanceof ApiError ? e.message : t('common:actionError'));
      refused();
    },
  });

  const revoke = useMutation({
    mutationFn: (id: string) => api.del(`/share-links/${id}`),
    onSuccess: () => {
      setRevoking(null);
      void invalidate();
    },
  });

  const toggle = (chart: ShareChart) => {
    setChartsMissing(false);
    setCharts((cur) => (cur.includes(chart) ? cur.filter((c) => c !== chart) : [...cur, chart]));
  };

  async function copy(link: ShareLinkInfo) {
    if (link.token && (await copyText(shareAddress(link.token)))) {
      setCopied(link.id);
      window.setTimeout(() => setCopied((cur) => (cur === link.id ? null : cur)), 2000);
    }
  }

  const newButton = !creating && (
    <Button className="ml-auto" onClick={() => setCreating(true)}>
      {t('shareLink.new')}
    </Button>
  );

  return (
    <Card className="animate-rise">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 sm:flex-1">
          <h2 className="font-display text-lg tracking-tight">{t('shareLink.title')}</h2>
          <p className="mt-1 text-sm text-ink-soft">{t('shareLink.description')}</p>
          <p className="mt-1 text-xs text-ink-faint">{t('shareLink.reach')}</p>
        </div>
        {!isDemo && newButton}
      </div>

      <DemoLock className="mt-4">
        {isDemo && newButton && <div className="mb-4 flex">{newButton}</div>}

        {creating && (
          <form
            ref={form}
            onSubmit={(e) => {
              e.preventDefault();
              if (create.isPending) return;
              if (charts.length === 0) {
                setChartsMissing(true);
                return refused();
              }
              create.mutate();
            }}
            className="mt-4 flex flex-col gap-4 border-t border-line pt-4"
          >
            <TextField
              id="share-note"
              label={t('shareLink.noteLabel')}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('shareLink.notePlaceholder')}
              maxLength={120}
              autoComplete="off"
              required
            />
            <p className="-mt-2 text-xs text-ink-faint">{t('shareLink.noteHint')}</p>
            <fieldset className="min-w-0">
              <legend className="mb-2 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('shareLink.chartsLabel')}
              </legend>
              {chartsMissing && (
                <p id="share-charts-missing" role="alert" className="mb-2 text-sm text-negative">
                  {t('shareLink.chartsMissing')}
                </p>
              )}
              <div className="flex flex-col gap-2">
                {SHARE_CHARTS.map((chart) => (
                  <label
                    key={chart}
                    className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-sm)] border border-line px-3 py-2 hover:bg-surface-2 pointer-coarse:min-h-9"
                  >
                    <input
                      type="checkbox"
                      value={chart}
                      className="mt-0.5 accent-[var(--color-brand)]"
                      checked={charts.includes(chart)}
                      onChange={() => toggle(chart)}
                      aria-invalid={chartsMissing || undefined}
                      aria-describedby={chartsMissing ? 'share-charts-missing' : undefined}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">
                        {t(`shareLink.chart.${chart}`)}
                      </span>
                      <span className="block text-xs text-ink-faint">
                        {t(`shareLink.chartHelp.${chart}`)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="min-w-0">
              <legend className="mb-2 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('shareLink.modeLabel')}
              </legend>
              <div className="flex flex-col gap-2">
                {SHARE_MODES.map((m) => (
                  <label key={m} className="flex cursor-pointer items-start gap-3 text-sm">
                    <input
                      type="radio"
                      name="share-mode"
                      className="mt-0.5 accent-[var(--color-brand)]"
                      checked={mode === m}
                      onChange={() => setMode(m)}
                    />
                    <span>
                      <span className="font-medium">{t(`shareLink.mode.${m}`)}</span>
                      <span className="block text-xs text-ink-faint">
                        {t(`shareLink.modeHelp.${m}`)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="min-w-0">
              <legend className="mb-2 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('shareLink.daysLabel')}
              </legend>
              <div className="flex flex-wrap gap-4">
                {SHARE_DAYS.map((d) => (
                  <label key={d} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="share-days"
                      className="accent-[var(--color-brand)]"
                      checked={days === d}
                      onChange={() => setDays(d)}
                    />
                    {t('shareLink.days', { count: d })}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 accent-[var(--color-brand)]"
                checked={useCode}
                onChange={(e) => setUseCode(e.target.checked)}
              />
              <span>
                <span className="font-medium">{t('shareLink.codeLabel')}</span>
                <span className="block text-xs text-ink-faint">{t('shareLink.codeHelp')}</span>
              </span>
            </label>
            <div className="sm:max-w-xs">
              <TextField
                id="share-password"
                type="password"
                label={t('shareLink.password')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
              <p className="mt-1 text-xs text-ink-faint">{t('shareLink.passwordWhy')}</p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3">
              {error && <Refusal>{error}</Refusal>}
              <Button
                variant="ghost"
                onClick={() => {
                  setCreating(false);
                  setError(null);
                  setPassword('');
                }}
              >
                {t('shareLink.cancel')}
              </Button>
              <Button type="submit" busy={create.isPending}>
                {t('shareLink.create')}
              </Button>
            </div>
          </form>
        )}

        <div className="mt-4 border-t border-line pt-4">
          {links && links.length > 0 ? (
            <ul className="flex flex-col divide-y divide-line">
              {links.map((link) => {
                const address = link.token ? shareAddress(link.token) : null;
                return (
                  <li
                    key={link.id}
                    className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium">
                        {link.note}
                        {fresh === link.id && (
                          <span role="status" className="ml-2 text-xs font-normal text-brand">
                            {t('shareLink.justCreated')}
                          </span>
                        )}
                      </p>
                      <p className="mt-1 text-xs text-ink-soft">
                        {link.charts.map((c) => t(`shareLink.chart.${c}`)).join(' · ')}
                        {' · '}
                        {t(`shareLink.mode.${link.mode}`)}
                      </p>
                      <p className="mt-1 text-xs text-ink-faint">
                        {t('shareLink.until', { date: formatDate(link.expiresAt) })}
                        {' · '}
                        {t('shareLink.opened', { count: link.openCount })}
                        {link.lastOpenedAt &&
                          ` · ${t('shareLink.lastOpened', { date: formatDate(link.lastOpenedAt) })}`}
                      </p>
                      {link.code && (
                        <p className="mt-1 text-xs text-ink-soft">
                          {t('shareLink.codeIs')}{' '}
                          <code className="font-mono text-sm tracking-wider">
                            {spaced(link.code)}
                          </code>
                        </p>
                      )}
                      {link.unreadable && (
                        <p role="alert" className="mt-1 text-xs text-negative">
                          {t('shareLink.unreadable')}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-3 text-xs">
                      {address && (
                        <>
                          <button
                            onClick={() => void copy(link)}
                            aria-label={t('shareLink.copyNamed', { note: link.note })}
                            className="text-ink-soft hover:text-ink pointer-coarse:min-h-9 pointer-coarse:px-2"
                          >
                            {copied === link.id ? t('shareLink.copied') : t('shareLink.copy')}
                          </button>
                          <a
                            href={address}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={t('shareLink.openNamed', { note: link.note })}
                            className="text-ink-soft hover:text-ink pointer-coarse:min-h-9 pointer-coarse:px-2"
                          >
                            {t('shareLink.open')}
                          </a>
                        </>
                      )}
                      <button
                        onClick={() => {
                          revoke.reset();
                          setRevoking(link);
                        }}
                        aria-label={t('shareLink.revokeNamed', { note: link.note })}
                        className="text-ink-faint hover:text-negative pointer-coarse:min-h-9 pointer-coarse:px-2"
                      >
                        {t('shareLink.revoke')}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : failed ? (
            <LoadError inline onRetry={() => void refetch()} retrying={isFetching} />
          ) : (
            <p className="text-sm text-ink-faint">{t('shareLink.empty')}</p>
          )}
        </div>
      </DemoLock>
      {revoking &&
        createPortal(
          <ConfirmDeleteDialog
            title={t('shareLink.revokeTitle')}
            name={revoking.note}
            bodySuffix={t('shareLink.revokeBody')}
            confirmLabel={t('shareLink.revoke')}
            pendingLabel={t('shareLink.revoking')}
            error={
              revoke.isError
                ? revoke.error instanceof ApiError
                  ? revoke.error.message
                  : t('common:actionError')
                : null
            }
            pending={revoke.isPending}
            onCancel={() => setRevoking(null)}
            onConfirm={() => revoke.mutate(revoking.id)}
          />,
          document.body,
        )}
    </Card>
  );
}
