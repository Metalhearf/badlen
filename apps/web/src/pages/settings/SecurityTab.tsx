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
  /**
   * False when the stored secret no longer decrypts, which is what a restore under
   * another `SECRET_ENCRYPTION_KEY` leaves behind. The server computes it from the row;
   * the card reads it to know which of the two proofs turning 2FA off will accept, and
   * never to decide anything itself.
   */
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

// Parse a user-agent into a browser + OS. Best-effort; UAs are messy, so this only aims
// to be readable, not exhaustive.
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
  // A refusal both buttons can meet, and one a reader has to be told about: the
  // demonstration account may not revoke anything, and a button that answers nothing
  // at all reads as a session that went away.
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
    onSuccess: revoked,
    onError: revokeFailed,
  });
  const all = sessions ?? [];
  const others = all.filter((s) => !s.current).length;
  const visible = showAll ? all : all.slice(0, SESSIONS_SHOWN);
  const isDemo = user?.isDemo ?? false;

  /**
   * Written once and placed twice, because the demonstration account puts it somewhere
   * else. It belongs at the right of the heading, where an account that may press it
   * finds it; under the veil it has to be inside the locked region instead, and a
   * second spelling of the same button is how the two would drift apart.
   */
  const revokeOthersButton =
    others > 0 ? (
      <button
        onClick={() => revokeOthers.mutate()}
        disabled={revokeOthers.isPending}
        className="shrink-0 rounded-[var(--radius-sm)] border px-3 py-2 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9"
      >
        {t('sessions.revokeOthers', { count: others })}
      </button>
    ) : null;

  return (
    <div className="flex flex-col gap-4">
      {/* Two-factor first: the primary security control. */}
      <TwoFactorCard />

      {/* Then the connected devices / sessions. */}
      <Card className="animate-rise !p-0 overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 className="font-display text-lg tracking-tight">{t('sessions.title')}</h2>
            <p className="mt-1 text-sm text-ink-soft">{t('sessions.description')}</p>
          </div>
          {!isDemo && revokeOthersButton}
        </div>
        {revokeError && (
          <p role="alert" className="border-b border-line px-5 py-3 text-sm text-negative">
            {revokeError}
          </p>
        )}
        {/* The heading and the sentence above stay outside: `inert` takes its subtree
            out of the accessibility tree, and a card that named itself and then went
            silent would be worse than the blur it replaces. What is locked is the two
            gestures that write, signing the other devices out and the bin on each row,
            and the list they act on comes with them, since a bin veiled on its own
            beside a live row reads as a drawing rather than a refusal. */}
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
                          <p className="truncate text-xs text-ink-faint">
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
                          onClick={() => revoke.mutate(s.id)}
                          disabled={revoke.isPending}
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
                  // 41px on `py-3` around a line of `text-xs`, three short of the floor.
                  // It is only drawn once there are more sessions than the card shows,
                  // which is why no earlier sweep had it in view.
                  className="w-full border-t border-line px-5 py-3 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9"
                >
                  {showAll ? t('sessions.showLess') : t('sessions.showAll', { count: all.length })}
                </button>
              )}
            </>
          ) : sessionsFailed ? (
            /* "Aucune autre session active" is a claim about who is signed in to this
            account, and printing it because a request failed is how a reader stops
            looking for the session they came here to revoke. */
            <LoadError inline onRetry={() => void refetchSessions()} retrying={sessionsFetching} />
          ) : sessionsLoading ? (
            /* The same sentence, and the same reason to withhold it, while the list is
            still on the wire: this reader is signed in, so the answer holds at least
            their own session and "aucune autre session active" cannot be true yet. It
            was printed all the same, for as long as the request took. */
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
  // The demonstration account is one account behind one password, handed to everybody
  // who visits. A visitor who turned a second factor on would hold the door shut behind
  // them for every visitor after. The server already refuses the write, so this changes
  // nothing about what can happen; it changes what is promised. The card still says the
  // feature exists, and says why it cannot be started here.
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
  // Asked to turn the factor on, and to turn it off on the account whose stored secret no
  // longer opens, where it stands in for the code.
  const [password, setPassword] = useState('');
  const [disabling, setDisabling] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  // The proof a fresh set of recovery codes now costs: a current code, or one of the
  // codes being replaced for the reader whose authenticator is the thing that is gone.
  // The same pair of fields the irreversible confirmations ask with, and the same
  // cached status query, so nothing is asked twice.
  const regenerateProof = useSecondFactor();
  // `error` covers the card-level failures (setup). The code checks get their own
  // messages, rendered against the input they are about.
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
  // Which step just succeeded, so the outcome is stated rather than inferred
  // from the screen swapping underneath the user.
  const [confirmed, setConfirmed] = useState<'enabled' | 'disabled' | null>(null);

  const invalidate = () => qc.invalidateQueries({ queryKey: qk.totpStatus() });

  // The account whose stored secret this instance can no longer decrypt: no code it can
  // be shown will ever be accepted, so the card asks for the password instead. Unread
  // status counts as readable, so a slow or failed call never offers the degraded field
  // to somebody whose authenticator works; the server decides either way.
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
    // The typed code stays put: a rejected code is almost always a stale one, so
    // the user only has to overwrite it, not restart the setup.
    onError: codeFailed,
  });

  const disable = useMutation({
    // One field or the other, never both: the server reads the stored secret to decide
    // which it requires, and sending the one it did not ask for buys nothing.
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
    // A fresh set is a second-factor proof of its own, so the server asks for the
    // current one before minting it, exactly as it does to turn the factor off.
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

  // Retyping clears the rejection so the message never outlives the code it judged.
  // The value arrives normalised: CodeField strips before it slices.
  function onCodeChange(v: string) {
    setCode(v);
    if (codeError) setCodeError(null);
  }

  // Same rule for the password the degraded path asks for: the refusal it earned goes
  // as soon as the value it judged changes.
  function onPasswordChange(v: string) {
    setPassword(v);
    if (codeError) setCodeError(null);
  }

  const enabled = status?.enabled ?? false;

  // An unread status is not a known one. Falling back to `false` printed
  // "désactivée" next to an "Activer" button on an account whose second factor was
  // on, which is the one thing a security card must never be wrong about: a reader
  // believing themselves unprotected changes their password for nothing, and one
  // reading it the other way leaves an account they think is protected.
  if (statusFailed && !status)
    return (
      <Card className="animate-rise">
        <h2 className="font-display text-lg tracking-tight">{t('twoFactor.title')}</h2>
        <LoadError inline onRetry={() => void refetchStatus()} retrying={statusFetching} />
      </Card>
    );

  /**
   * The one control this card offers right now, whichever of the two it is. Named
   * rather than written twice, because the demonstration account draws it somewhere
   * else and two spellings of one button drift apart.
   */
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
      {/* From `sm` up the description shrinks rather than pushing the control onto a
          line of its own; below it the row wraps and `ml-auto` keeps that control at the
          right edge. Not `flex-1` at every width: on a phone it broke this title over
          three lines to seat one button beside it. */}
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
          {/* Said on arrival and not only once the disable step is open: this reader's
              authenticator has been refused at every sign-in since the restore, and
              nothing on this screen told them why. */}
          {secretLost && (
            <p role="status" className="measure mt-1 text-sm text-negative">
              {t('twoFactor.secretLost')}
            </p>
          )}
        </div>
        {!isDemo && action}
      </div>

      {/* A sentence in the place of the button ("Désactivé en mode démonstration.")
          says the right thing and shows nothing: a visitor weighing whether to run this
          app on their own machine cannot see that it offers a second factor at all. The
          button is drawn under the veil every other locked setting wears, and it leaves
          the heading row to get there so the sentence can read across the card instead
          of into its right-hand column. */}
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
              {/* The pair in a box of its own, so they wrap together: loose in the
                  row, the short one squeezed in beside the shrunk field and left the
                  long one alone on the next line. `ml-auto` and not `justify-end` on
                  the row, which would push the field right along with them. */}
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

      {/* Disable step: confirm with a code, or with the password when the stored
          secret can no longer be opened and no code could ever be right. */}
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

      {/* The step that just completed, said out loud. Without this the screen
          simply swaps and the user is left to infer that the code was accepted. */}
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
          {/* The reader whose stored secret no longer opens is not stuck here: the link
              under the field swaps it for a recovery code, which is the proof that
              still works on that account. */}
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

/**
 * A rejected code belongs under the field it was typed in, not at the foot of the
 * card. `role="alert"` announces it, and the id is what the input points at.
 */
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
  // Closing this box destroys the only copy of these codes, so the acknowledgement
  // has to be an act rather than a stray click on the nearest control.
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
        {/* Full width on a phone, and at the right edge from `sm` up: the wrapper
            carries the alignment, an inline-flex button having no box to push. */}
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
