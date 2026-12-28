import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { useAuth } from '../../auth/AuthProvider';
import { formatDate } from '../../lib/preferences';
import { copyText } from '../../lib/clipboard';
import { downloadBlob } from '../../lib/download';
import { Button, Card, CodeField, PendingRows, Refusal, TextField } from '../../components/ui';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { SecondFactorFields, useSecondFactor } from './SecondFactor';
import { LoadError } from '../../components/LoadError';
import { DemoLock } from '../../components/DemoLock';
import { IconCheck, IconComputer, IconPhone, IconTrash } from '../../components/icons';
import { useQuietToasts } from '../../components/progress/AchievementToasts';

interface TotpStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
  /** False when the stored secret no longer decrypts (a restore under another key). */
  secretReadable: boolean;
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
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
}

interface AgentInfo {
  browser: string;
  os: string;
  mobile: boolean;
}

// Best-effort: readable, not exhaustive.
function parseAgent(ua: string | null, t: TFunction): AgentInfo {
  if (!ua) return { browser: t('device.unknown'), os: '', mobile: false };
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
  return { browser, os, mobile: /Mobile|Android|iPhone|iPad/.test(ua) };
}

const SESSIONS_SHOWN = 5;

export function SecurityTab() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const qc = useQueryClient();
  const [showAll, setShowAll] = useState(false);
  const [askingOthers, setAskingOthers] = useState(false);
  const [signedOut, setSignedOut] = useState(0);
  const {
    data: sessions,
    isError: sessionsFailed,
    isFetching: sessionsFetching,
    isLoading: sessionsLoading,
    refetch: refetchSessions,
  } = useQuery({
    queryKey: qk.sessions(),
    queryFn: () => api.get<Session[]>('/auth/sessions'),
  });
  // The demo may not revoke; a silent button would read as a vanished session.
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const revokeFailed = (e: unknown) =>
    setRevokeError(e instanceof ApiError ? e.message : t('common:actionError'));
  const revoked = () => {
    setRevokeError(null);
    void qc.invalidateQueries({ queryKey: qk.sessions() });
  };
  const revoke = useMutation({
    mutationFn: (id: string) => api.del(`/auth/sessions/${id}`),
    onSuccess: revoked,
    onError: revokeFailed,
  });
  const revokeOthers = useMutation({
    mutationFn: () => api.post('/auth/sessions/revoke-others'),
    onSuccess: () => {
      setSignedOut(others);
      setAskingOthers(false);
      revoked();
    },
    onError: revokeFailed,
  });
  // This device first: the list is read as "you, then the rest".
  const all = [...(sessions ?? [])].sort((a, b) => Number(b.current) - Number(a.current));
  const others = all.filter((s) => !s.current).length;
  const visible = showAll ? all : all.slice(0, SESSIONS_SHOWN);
  const isDemo = user?.isDemo ?? false;

  // Placed in the heading, or under the veil on the demo.
  const revokeOthersButton =
    others > 0 ? (
      askingOthers ? (
        <div className="flex shrink-0 flex-col gap-2 max-sm:w-full sm:items-end">
          <p className="text-xs text-ink-soft">{t('sessions.confirmOthers', { count: others })}</p>
          <div className="flex gap-2">
            <button
              onClick={() => !revokeOthers.isPending && revokeOthers.mutate()}
              aria-disabled={revokeOthers.isPending || undefined}
              className="rounded-[var(--radius-sm)] bg-negative px-3 py-2 text-xs font-medium text-paper hover:brightness-110 aria-disabled:opacity-70 pointer-coarse:min-h-9"
            >
              {t('sessions.confirmRevoke')}
            </button>
            <button
              onClick={() => setAskingOthers(false)}
              className="rounded-[var(--radius-sm)] border px-3 py-2 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9"
            >
              {t('sessions.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => {
            setSignedOut(0);
            setAskingOthers(true);
          }}
          className="shrink-0 rounded-[var(--radius-sm)] border px-3 py-2 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink max-sm:w-full pointer-coarse:min-h-9"
        >
          {t('sessions.revokeOthers', { count: others })}
        </button>
      )
    ) : null;

  return (
    <div className="flex flex-col gap-4">
      {/* Two-factor first: the primary security control. */}
      <TwoFactorCard />

      {/* Then the connected devices / sessions. */}
      <Card className="animate-rise !p-0 overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4 max-sm:flex-col max-sm:items-stretch">
          <div>
            <h2 className="font-display text-lg tracking-tight">{t('sessions.title')}</h2>
            <p className="mt-1 text-sm text-ink-soft">{t('sessions.description')}</p>
          </div>
          {!isDemo && revokeOthersButton}
        </div>
        {signedOut > 0 && (
          <p role="status" className="border-b border-line px-5 py-3 text-sm text-ink-soft">
            {t('sessions.signedOut', { count: signedOut })}
          </p>
        )}
        {revokeError && (
          <p role="alert" className="border-b border-line px-5 py-3 text-sm text-negative">
            {revokeError}
          </p>
        )}
        {/* The heading stays outside: `inert` would silence it too. */}
        <DemoLock>
          {isDemo && revokeOthersButton && (
            <div className="flex justify-end border-b border-line px-5 py-3">
              {revokeOthersButton}
            </div>
          )}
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
                        {info.mobile ? (
                          <IconPhone aria-hidden className="h-6 w-6 shrink-0 text-ink-soft" />
                        ) : (
                          <IconComputer aria-hidden className="h-6 w-6 shrink-0 text-ink-soft" />
                        )}
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                            <span>
                              {info.browser}
                              {info.os && (
                                <span className="text-ink-soft">
                                  {' · '}
                                  {info.os}
                                </span>
                              )}
                            </span>
                            {s.current && (
                              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                                {t('sessions.current')}
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-ink-faint">
                            {s.ip ? `${s.ip} · ` : ''}
                            {t('sessions.since', {
                              created: formatDate(s.createdAt),
                              seen: formatDate(s.lastUsedAt),
                              expires: formatDate(s.expiresAt),
                            })}
                          </p>
                        </div>
                      </div>
                      {!s.current && (
                        <button
                          onClick={() => !revoke.isPending && revoke.mutate(s.id)}
                          aria-disabled={revoke.isPending || undefined}
                          aria-label={t('sessions.revoke')}
                          className="inline-flex shrink-0 items-center justify-center rounded p-2 text-ink-faint hover:bg-surface-2 hover:text-negative pointer-coarse:min-h-9 pointer-coarse:min-w-9"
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
                  className="w-full border-t border-line px-5 py-3 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9"
                >
                  {showAll ? t('sessions.showLess') : t('sessions.showAll', { count: all.length })}
                </button>
              )}
            </>
          ) : sessionsFailed ? (
            /* Never the empty-list sentence on a failure: it is a claim about who is signed in. */
            <LoadError inline onRetry={() => void refetchSessions()} retrying={sessionsFetching} />
          ) : sessionsLoading ? (
            /* Nor while loading: this reader's own session is at least in the answer. */
            <PendingRows label={t('sessions.loading')} className="px-5 py-5" />
          ) : (
            <p className="px-5 py-5 text-sm text-ink-faint">{t('sessions.empty')}</p>
          )}
        </DemoLock>
      </Card>
    </div>
  );
}

function TwoFactorCard() {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();
  const { user } = useAuth();
  // A visitor's second factor would lock out every visitor after; the server refuses too.
  const isDemo = user?.isDemo ?? false;
  const {
    data: status,
    isError: statusFailed,
    isFetching: statusFetching,
    refetch: refetchStatus,
  } = useQuery({
    queryKey: qk.totpStatus(),
    queryFn: () => api.get<TotpStatus>('/auth/2fa/status'),
  });

  // Local flow state: the pending setup (secret + QR) and the code being typed.
  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [code, setCode] = useState('');
  // Also stands in for the code when the stored secret no longer opens.
  const [password, setPassword] = useState('');
  const [disabling, setDisabling] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  // A current code, or one of the codes being replaced.
  const regenerateProof = useSecondFactor();
  // Card-level failures; code checks report against their own input.
  const [error, setError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [card, refused] = useRefusalFocus<HTMLDivElement>();
  const failed = (e: unknown) => {
    setError(e instanceof ApiError ? e.message : t('common:actionError'));
    refused();
  };
  const codeFailed = (e: unknown) => {
    setCodeError(e instanceof ApiError ? e.message : t('twoFactor.invalidCode'));
    refused();
  };
  // Freshly minted recovery codes, shown exactly once until dismissed.
  const [freshCodes, setFreshCodes] = useState<string[] | null>(null);
  // Which step just succeeded, so it is said rather than inferred.
  const [confirmed, setConfirmed] = useState<'enabled' | 'disabled' | null>(null);

  const invalidate = () => qc.invalidateQueries({ queryKey: qk.totpStatus() });

  // Ask for the password instead of a code that can never match. An unread status counts as
  // readable; the server decides either way.
  const secretLost = (status?.enabled ?? false) && status?.secretReadable === false;

  const startSetup = useMutation({
    mutationFn: () => api.post<TotpSetup>('/auth/2fa/setup'),
    onSuccess: (s) => {
      setError(null);
      setCodeError(null);
      setConfirmed(null);
      setCode('');
      setSetup(s);
    },
    onError: failed,
  });

  const enable = useMutation({
    mutationFn: () => api.post<RecoveryCodesResponse>('/auth/2fa/enable', { code, password }),
    onSuccess: (r) => {
      setSetup(null);
      setCode('');
      setPassword('');
      setError(null);
      setCodeError(null);
      setConfirmed('enabled');
      setFreshCodes(r.recoveryCodes);
      void invalidate();
    },
    // Keep the typed code: a rejected one is usually stale, so overwriting is enough.
    onError: codeFailed,
  });

  const disable = useMutation({
    mutationFn: () => api.post('/auth/2fa/disable', secretLost ? { password } : { code }),
    onSuccess: () => {
      setDisabling(false);
      setCode('');
      setPassword('');
      setError(null);
      setCodeError(null);
      setConfirmed('disabled');
      setFreshCodes(null);
      void invalidate();
    },
    onError: codeFailed,
  });

  const regenerate = useMutation({
    mutationFn: () =>
      api.post<RecoveryCodesResponse>('/auth/2fa/recovery-codes', regenerateProof.proof),
    onSuccess: (r) => {
      setRegenerating(false);
      regenerateProof.reset();
      setError(null);
      setConfirmed(null);
      setFreshCodes(r.recoveryCodes);
      void invalidate();
    },
    onError: (e) => {
      setError(e instanceof ApiError ? e.message : t('twoFactor.invalidCode'));
      refused();
    },
  });

  function cancel() {
    setSetup(null);
    setDisabling(false);
    setRegenerating(false);
    regenerateProof.reset();
    setCode('');
    setPassword('');
    setError(null);
    setCodeError(null);
  }

  // Retyping clears the rejection; the value arrives normalised.
  function onCodeChange(v: string) {
    setCode(v);
    if (codeError) setCodeError(null);
  }

  function onPasswordChange(v: string) {
    setPassword(v);
    if (codeError) setCodeError(null);
  }

  const enabled = status?.enabled ?? false;

  // An unread status is not `false`: a security card must never misstate it.
  if (statusFailed && !status)
    return (
      <Card className="animate-rise">
        <h2 className="font-display text-lg tracking-tight">{t('twoFactor.title')}</h2>
        <LoadError inline onRetry={() => void refetchStatus()} retrying={statusFetching} />
      </Card>
    );

  // Placed in the heading row, or under the veil on the demo.
  const action =
    enabled && !disabling ? (
      <Button className="ml-auto" variant="outline" onClick={() => setDisabling(true)}>
        {t('twoFactor.disable')}
      </Button>
    ) : !enabled && !setup ? (
      <Button className="ml-auto" onClick={() => startSetup.mutate()} busy={startSetup.isPending}>
        {t('twoFactor.enable')}
      </Button>
    ) : null;

  return (
    <Card className="animate-rise" ref={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 sm:flex-1">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-lg tracking-tight">{t('twoFactor.title')}</h2>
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
          {/* Said on arrival: this reader's codes have been refused since the restore. */}
          {secretLost && (
            <p role="status" className="measure mt-1 text-sm text-negative">
              {t('twoFactor.secretLost')}
            </p>
          )}
        </div>
        {!isDemo && action}
      </div>

      {/* The button stays drawn under the veil, so the demo shows the feature exists. */}
      {isDemo && action && <DemoLock className="mt-4">{action}</DemoLock>}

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
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!enable.isPending) enable.mutate();
              }}
              className="mt-4 flex flex-wrap items-end gap-3"
            >
              <div className="min-w-[10rem] flex-1">
                <TextField
                  id="totp-enable-password"
                  label={t('profile.currentPassword')}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => onPasswordChange(e.target.value)}
                  required
                  aria-invalid={codeError ? true : undefined}
                  aria-describedby={codeError ? 'totp-enable-code-error' : undefined}
                />
              </div>
              <div className="min-w-[10rem] flex-1">
                <CodeField
                  id="totp-enable-code"
                  label={t('twoFactor.codeLabel')}
                  value={code}
                  onChange={onCodeChange}
                  placeholder="000000"
                  invalid={Boolean(codeError)}
                  describedBy={codeError ? 'totp-enable-code-error' : undefined}
                />
              </div>
              {/* Boxed so the pair wraps together; `ml-auto` leaves the field where it is. */}
              <div className="ml-auto flex items-center gap-3">
                <Button variant="ghost" onClick={cancel}>
                  {t('twoFactor.cancel')}
                </Button>
                <Button type="submit" busy={enable.isPending}>
                  {t('twoFactor.confirm')}
                </Button>
              </div>
            </form>
            {codeError && <CodeError id="totp-enable-code-error" message={codeError} />}
          </div>
        </div>
      )}

      {enabled && disabling && (
        <div className="mt-5 border-t border-line pt-5">
          {secretLost && (
            <p
              role="status"
              className="measure mb-4 rounded-[var(--radius-sm)] border bg-surface-2 px-4 py-3 text-sm text-negative"
            >
              {t('twoFactor.secretLostDisable')}
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!disable.isPending) disable.mutate();
            }}
            className="flex flex-wrap items-end gap-3"
          >
            <div className="min-w-[10rem] flex-1 sm:max-w-xs">
              {secretLost ? (
                <TextField
                  id="totp-disable-password"
                  label={t('twoFactor.disablePasswordLabel')}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => onPasswordChange(e.target.value)}
                  required
                  aria-invalid={codeError ? true : undefined}
                  aria-describedby={codeError ? 'totp-disable-code-error' : undefined}
                />
              ) : (
                <CodeField
                  id="totp-disable-code"
                  label={t('twoFactor.disableCodeLabel')}
                  value={code}
                  onChange={onCodeChange}
                  placeholder="000000"
                  invalid={Boolean(codeError)}
                  describedBy={codeError ? 'totp-disable-code-error' : undefined}
                />
              )}
            </div>
            <div className="ml-auto flex items-center gap-3">
              <Button variant="ghost" onClick={cancel}>
                {t('twoFactor.cancel')}
              </Button>
              <Button type="submit" variant="outline" busy={disable.isPending}>
                {t('twoFactor.confirmDisable')}
              </Button>
            </div>
          </form>
          {codeError && <CodeError id="totp-disable-code-error" message={codeError} />}
        </div>
      )}

      {confirmed && (
        <div
          role="status"
          className="mt-5 flex items-start gap-3 rounded-[var(--radius-sm)] border bg-brand-soft px-4 py-3"
        >
          <IconCheck aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-brand" />
          <div>
            <p className="text-sm font-medium text-brand">
              {confirmed === 'enabled'
                ? t('twoFactor.enableConfirmed')
                : t('twoFactor.disableConfirmed')}
            </p>
            <p className="mt-0.5 text-xs text-ink-soft">
              {confirmed === 'enabled'
                ? t('twoFactor.enableConfirmedNext')
                : t('twoFactor.disableConfirmedNext')}
            </p>
          </div>
          {confirmed === 'disabled' && (
            <Button variant="ghost" className="ml-auto shrink-0" onClick={() => setConfirmed(null)}>
              {t('twoFactor.dismissConfirmation')}
            </Button>
          )}
        </div>
      )}

      {/* Freshly minted recovery codes: shown exactly once. */}
      {freshCodes && (
        <RecoveryCodesBox
          codes={freshCodes}
          onDismiss={() => {
            setFreshCodes(null);
            setConfirmed(null);
          }}
        />
      )}

      {/* Recovery codes management, visible once 2FA is on. */}
      {enabled && !disabling && !freshCodes && (
        <div className="mt-5 border-t border-line pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">{t('twoFactor.recoveryTitle')}</p>
              <p className="text-xs text-ink-faint">
                {t('twoFactor.recoveryLeft', { count: status?.recoveryCodesLeft ?? 0 })}
              </p>
            </div>
            {!regenerating && (
              <Button className="ml-auto" variant="outline" onClick={() => setRegenerating(true)}>
                {t('twoFactor.regenerate')}
              </Button>
            )}
          </div>
          {regenerating && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!regenerate.isPending) regenerate.mutate();
              }}
            >
              <SecondFactorFields
                id="totp-regenerate"
                state={regenerateProof}
                why={t('twoFactor.regenerateWhy')}
              />
              <div className="mt-3 flex items-center justify-end gap-3">
                <Button variant="ghost" onClick={cancel}>
                  {t('twoFactor.cancel')}
                </Button>
                <Button type="submit" variant="outline" busy={regenerate.isPending}>
                  {t('twoFactor.confirm')}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}

      {error && <Refusal className="mt-3">{error}</Refusal>}
    </Card>
  );
}

/** A rejected code, under its field; the input points at the id. */
function CodeError({ id, message }: { id: string; message: string }) {
  const { t } = useTranslation('settings');
  return (
    <p id={id} role="alert" className="mt-2 text-sm text-negative">
      {message}
      <span className="mt-0.5 block text-xs text-ink-soft">{t('twoFactor.codeRetryHint')}</span>
    </p>
  );
}

function RecoveryCodesBox({ codes, onDismiss }: { codes: string[]; onDismiss: () => void }) {
  const { t } = useTranslation('settings');
  const [copied, setCopied] = useState(false);
  useQuietToasts();
  // Closing destroys the only copy of the codes, so acknowledging is an explicit act.
  const [acknowledged, setAcknowledged] = useState(false);
  const text = codes.join('\n');

  async function copy() {
    setCopied(await copyText(text));
  }

  function download() {
    downloadBlob('badlen-codes-recuperation.txt', `${text}\n`, 'text/plain');
  }

  return (
    <div className="mt-5 rounded-[var(--radius-sm)] border bg-brand-soft p-4">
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
      <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
        <Button variant="outline" onClick={copy}>
          {copied ? t('recoveryBox.copied') : t('recoveryBox.copy')}
        </Button>
        <Button variant="outline" onClick={download}>
          {t('recoveryBox.download')}
        </Button>
      </div>
      <div className="mt-4 border-t pt-4">
        <label className="flex cursor-pointer items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand)]"
          />
          <span>{t('recoveryBox.ackCheckbox')}</span>
        </label>
        <p className="mt-1 pl-6 text-xs text-ink-soft">{t('recoveryBox.ackWhy')}</p>
        <div className="mt-3 sm:flex sm:justify-end">
          <Button
            className="w-full px-6 py-3 sm:w-auto"
            disabled={!acknowledged}
            onClick={onDismiss}
          >
            {t('recoveryBox.saved')}
          </Button>
        </div>
      </div>
    </div>
  );
}
