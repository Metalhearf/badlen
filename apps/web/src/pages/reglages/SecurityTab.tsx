import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { api, ApiError } from '../../lib/api';
import { formatDate } from '../../lib/prefs';
import { copyText } from '../../lib/clipboard';
import { downloadBlob } from '../../lib/download';
import { Button, Card, TextField } from '../../components/ui';
import { IconTrash } from '../../components/icons';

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

interface Session {
  id: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  expiresAt: string;
  current: boolean;
}

interface AgentInfo {
  browser: string;
  os: string;
  osEmoji: string;
  deviceEmoji: string;
}

// Parse a user-agent into a browser + OS with recognizable emoji. Best-effort;
// UAs are messy, so this only aims to be readable, not exhaustive.
function parseAgent(ua: string | null, t: TFunction): AgentInfo {
  if (!ua) return { browser: t('device.unknown'), os: '', osEmoji: '❓', deviceEmoji: '💻' };
  const browser = /Firefox/.test(ua)
    ? 'Firefox'
    : /Edg/.test(ua)
      ? 'Edge'
      : /Chrome|CriOS/.test(ua)
        ? 'Chrome'
        : /Safari/.test(ua)
          ? 'Safari'
          : t('device.browser');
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
  // No Android robot: it reads as "bot" in a device list. The device emoji covers it.
  const osEmoji =
    os === 'Windows' ? '🪟' : os === 'macOS' || os === 'iOS' ? '🍎' : os === 'Linux' ? '🐧' : '';
  const deviceEmoji = /Mobile|Android|iPhone|iPad/.test(ua) ? '📱' : '💻';
  return { browser, os, osEmoji, deviceEmoji };
}

const SESSIONS_SHOWN = 5;

export function SecurityTab() {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();
  const [showAll, setShowAll] = useState(false);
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
  const all = sessions ?? [];
  const others = all.filter((s) => !s.current).length;
  const visible = showAll ? all : all.slice(0, SESSIONS_SHOWN);

  return (
    <div className="flex flex-col gap-4">
      {/* Two-factor first: the primary security control. */}
      <TwoFactorCard />

      {/* Then the connected devices / sessions. */}
      <Card className="animate-rise !p-0 overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h3 className="font-display text-lg tracking-tight">{t('sessions.title')}</h3>
            <p className="mt-1 text-sm text-ink-soft">{t('sessions.description')}</p>
          </div>
          {others > 0 && (
            <button
              onClick={() => revokeOthers.mutate()}
              disabled={revokeOthers.isPending}
              className="shrink-0 rounded-[var(--radius-sm)] border border-line-strong px-3 py-2 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink"
            >
              {t('sessions.revokeOthers', { count: others })}
            </button>
          )}
        </div>
        {all.length ? (
          <>
            <ul>
              {visible.map((s) => {
                const info = parseAgent(s.userAgent, t);
                return (
                  <li
                    key={s.id}
                    className="flex items-center justify-between gap-3 border-b border-line px-5 py-3 last:border-0"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="shrink-0 text-2xl leading-none" aria-hidden>
                        {info.deviceEmoji}
                      </span>
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                          <span>
                            {info.browser}
                            {info.os && (
                              <span className="text-ink-soft">
                                {' · '}
                                {info.os}
                                {info.osEmoji && ` ${info.osEmoji}`}
                              </span>
                            )}
                          </span>
                          {s.current && (
                            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                              {t('sessions.current')}
                            </span>
                          )}
                        </p>
                        <p className="truncate text-xs text-ink-faint">
                          {s.ip ? `${s.ip} · ` : ''}
                          {t('sessions.since', {
                            created: formatDate(s.createdAt),
                            expires: formatDate(s.expiresAt),
                          })}
                        </p>
                      </div>
                    </div>
                    {!s.current && (
                      <button
                        onClick={() => revoke.mutate(s.id)}
                        disabled={revoke.isPending}
                        aria-label={t('sessions.revoke')}
                        className="shrink-0 rounded p-2 text-ink-faint hover:bg-surface-2 hover:text-negative"
                      >
                        <IconTrash width={16} height={16} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {all.length > SESSIONS_SHOWN && (
              <button
                onClick={() => setShowAll((v) => !v)}
                className="w-full border-t border-line px-5 py-3 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink"
              >
                {showAll ? t('sessions.showLess') : t('sessions.showAll', { count: all.length })}
              </button>
            )}
          </>
        ) : (
          <p className="px-5 py-5 text-sm text-ink-faint">{t('sessions.empty')}</p>
        )}
      </Card>
    </div>
  );
}

function TwoFactorCard() {
  const { t } = useTranslation('settings');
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
    onError: (e) => setError(e instanceof ApiError ? e.message : t('twoFactor.setupFailed')),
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
    onError: (e) => setError(e instanceof ApiError ? e.message : t('twoFactor.invalidCode')),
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
    onError: (e) => setError(e instanceof ApiError ? e.message : t('twoFactor.invalidCode')),
  });

  const regenerate = useMutation({
    mutationFn: () => api.post<RecoveryCodesResponse>('/auth/2fa/recovery-codes'),
    onSuccess: (r) => {
      setError(null);
      setFreshCodes(r.recoveryCodes);
      void invalidate();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('twoFactor.regenerateFailed')),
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
            <h3 className="font-display text-lg tracking-tight">{t('twoFactor.title')}</h3>
            {enabled ? (
              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                {t('twoFactor.enabled')}
              </span>
            ) : (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-faint">
                {t('twoFactor.disabled')}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-ink-soft">{t('twoFactor.description')}</p>
        </div>
        {enabled && !disabling && (
          <Button variant="outline" onClick={() => setDisabling(true)}>
            {t('twoFactor.disable')}
          </Button>
        )}
        {!enabled && !setup && (
          <Button onClick={() => startSetup.mutate()} disabled={startSetup.isPending}>
            {startSetup.isPending ? '…' : t('twoFactor.enable')}
          </Button>
        )}
      </div>

      {/* Setup step: show the QR + secret, then confirm with a code. */}
      {!enabled && setup && (
        <div className="mt-5 flex flex-col gap-4 border-t border-line pt-5 sm:flex-row sm:items-start">
          <img
            src={setup.qrDataUrl}
            alt={t('twoFactor.qrAlt')}
            className="h-40 w-40 shrink-0 rounded-[var(--radius-sm)] border border-line bg-paper p-2"
          />
          <div className="flex-1">
            <p className="text-sm text-ink-soft">{t('twoFactor.scanPrompt')}</p>
            <code className="mt-2 block break-all rounded-[var(--radius-sm)] bg-surface-2 px-3 py-2 font-mono text-sm">
              {setup.secret}
            </code>
            <div className="mt-4 flex items-end gap-3">
              <div className="flex-1">
                <TextField
                  id="totp-enable-code"
                  label={t('twoFactor.codeLabel')}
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
                {enable.isPending ? '…' : t('twoFactor.confirm')}
              </Button>
              <Button variant="ghost" onClick={cancel}>
                {t('twoFactor.cancel')}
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
              label={t('twoFactor.disableCodeLabel')}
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
            {disable.isPending ? '…' : t('twoFactor.confirmDisable')}
          </Button>
          <Button variant="ghost" onClick={cancel}>
            {t('twoFactor.cancel')}
          </Button>
        </div>
      )}

      {/* Freshly minted recovery codes: shown exactly once. */}
      {freshCodes && <RecoveryCodesBox codes={freshCodes} onDismiss={() => setFreshCodes(null)} />}

      {/* Recovery codes management, visible once 2FA is on. */}
      {enabled && !disabling && !freshCodes && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
          <div>
            <p className="text-sm font-medium">{t('twoFactor.recoveryTitle')}</p>
            <p className="text-xs text-ink-faint">
              {t('twoFactor.recoveryLeft', { count: status?.recoveryCodesLeft ?? 0 })}
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() => regenerate.mutate()}
            disabled={regenerate.isPending}
          >
            {regenerate.isPending ? '…' : t('twoFactor.regenerate')}
          </Button>
        </div>
      )}

      {error && <p className="mt-3 text-sm text-negative">{error}</p>}
    </Card>
  );
}

function RecoveryCodesBox({ codes, onDismiss }: { codes: string[]; onDismiss: () => void }) {
  const { t } = useTranslation('settings');
  const [copied, setCopied] = useState(false);
  const text = codes.join('\n');

  async function copy() {
    setCopied(await copyText(text));
  }

  function download() {
    downloadBlob('badlen-codes-recuperation.txt', `${text}\n`, 'text/plain');
  }

  return (
    <div className="mt-5 rounded-[var(--radius-sm)] border border-brand bg-brand-soft p-4">
      <p className="text-sm font-medium text-brand">{t('recoveryBox.keepSafe')}</p>
      <p className="mt-1 text-xs text-ink-soft">{t('recoveryBox.oncePerCode')}</p>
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
        <Button onClick={copy}>{copied ? t('recoveryBox.copied') : t('recoveryBox.copy')}</Button>
        <Button variant="outline" onClick={download}>
          {t('recoveryBox.download')}
        </Button>
        <Button variant="ghost" onClick={onDismiss}>
          {t('recoveryBox.saved')}
        </Button>
      </div>
    </div>
  );
}
