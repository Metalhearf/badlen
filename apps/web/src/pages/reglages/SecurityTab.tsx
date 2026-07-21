import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  createdAt: string;
  expiresAt: string;
  current: boolean;
}

function describeAgent(ua: string | null): string {
  if (!ua) return 'Appareil inconnu';
  const browser = /Firefox/.test(ua)
    ? 'Firefox'
    : /Edg/.test(ua)
      ? 'Edge'
      : /Chrome/.test(ua)
        ? 'Chrome'
        : /Safari/.test(ua)
          ? 'Safari'
          : 'Navigateur';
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
  return os ? `${browser} · ${os}` : browser;
}

export function SecurityTab() {
  const qc = useQueryClient();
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
  const others = (sessions ?? []).filter((s) => !s.current).length;

  return (
    <div className="flex flex-col gap-4">
      <Card className="animate-rise !p-0 overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h3 className="font-display text-lg tracking-tight">Appareils connectés</h3>
            <p className="mt-1 text-sm text-ink-soft">
              Sessions actives (jetons « se souvenir de moi »). Révoquez celles que vous ne
              reconnaissez pas.
            </p>
          </div>
          {others > 0 && (
            <button
              onClick={() => revokeOthers.mutate()}
              disabled={revokeOthers.isPending}
              className="shrink-0 rounded-[var(--radius-sm)] border border-line-strong px-3 py-2 text-xs text-ink-soft hover:bg-surface-2 hover:text-ink"
            >
              Déconnecter les autres ({others})
            </button>
          )}
        </div>
        {sessions?.length ? (
          <ul>
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center justify-between border-b border-line px-5 py-3 last:border-0">
                <div>
                  <p className="text-sm font-medium">
                    {describeAgent(s.userAgent)}
                    {s.current && (
                      <span className="ml-2 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                        session actuelle
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-ink-faint">
                    Depuis le {formatDate(s.createdAt)} · expire le {formatDate(s.expiresAt)}
                  </p>
                </div>
                {!s.current && (
                  <button
                    onClick={() => revoke.mutate(s.id)}
                    disabled={revoke.isPending}
                    aria-label="Révoquer"
                    className="rounded p-2 text-ink-faint hover:bg-surface-2 hover:text-negative"
                  >
                    <IconTrash width={16} height={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-5 text-sm text-ink-faint">Aucune autre session active.</p>
        )}
      </Card>

      <TwoFactorCard />
    </div>
  );
}

function TwoFactorCard() {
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
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Échec de la configuration'),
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
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Code invalide'),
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
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Code invalide'),
  });

  const regenerate = useMutation({
    mutationFn: () => api.post<RecoveryCodesResponse>('/auth/2fa/recovery-codes'),
    onSuccess: (r) => {
      setError(null);
      setFreshCodes(r.recoveryCodes);
      void invalidate();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Échec de la régénération'),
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
            <h3 className="font-display text-lg tracking-tight">Double authentification (2FA)</h3>
            {enabled ? (
              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                activée
              </span>
            ) : (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-faint">
                désactivée
              </span>
            )}
          </div>
          <p className="mt-1 max-w-prose text-sm text-ink-soft">
            Protégez votre compte avec un code à usage unique généré par une application
            d'authentification (Google Authenticator, Aegis, etc.).
          </p>
        </div>
        {enabled && !disabling && (
          <Button variant="outline" onClick={() => setDisabling(true)}>
            Désactiver
          </Button>
        )}
        {!enabled && !setup && (
          <Button onClick={() => startSetup.mutate()} disabled={startSetup.isPending}>
            {startSetup.isPending ? '…' : 'Activer'}
          </Button>
        )}
      </div>

      {/* Setup step: show the QR + secret, then confirm with a code. */}
      {!enabled && setup && (
        <div className="mt-5 flex flex-col gap-4 border-t border-line pt-5 sm:flex-row sm:items-start">
          <img
            src={setup.qrDataUrl}
            alt="QR code de configuration 2FA"
            className="h-40 w-40 shrink-0 rounded-[var(--radius-sm)] border border-line bg-paper p-2"
          />
          <div className="flex-1">
            <p className="text-sm text-ink-soft">
              Scannez ce QR code, ou saisissez cette clé manuellement :
            </p>
            <code className="mt-2 block break-all rounded-[var(--radius-sm)] bg-surface-2 px-3 py-2 font-mono text-sm">
              {setup.secret}
            </code>
            <div className="mt-4 flex items-end gap-3">
              <div className="flex-1">
                <TextField
                  id="totp-enable-code"
                  label="Code à 6 chiffres"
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
                {enable.isPending ? '…' : 'Confirmer'}
              </Button>
              <Button variant="ghost" onClick={cancel}>
                Annuler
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
              label="Code à 6 chiffres pour désactiver"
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
            {disable.isPending ? '…' : 'Confirmer la désactivation'}
          </Button>
          <Button variant="ghost" onClick={cancel}>
            Annuler
          </Button>
        </div>
      )}

      {/* Freshly minted recovery codes: shown exactly once. */}
      {freshCodes && (
        <RecoveryCodesBox codes={freshCodes} onDismiss={() => setFreshCodes(null)} />
      )}

      {/* Recovery codes management, visible once 2FA is on. */}
      {enabled && !disabling && !freshCodes && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
          <div>
            <p className="text-sm font-medium">Codes de récupération</p>
            <p className="max-w-prose text-xs text-ink-faint">
              Codes restants : {status?.recoveryCodesLeft ?? 0}. Utilisez-en un si vous perdez
              l'accès à votre application d'authentification.
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() => regenerate.mutate()}
            disabled={regenerate.isPending}
          >
            {regenerate.isPending ? '…' : 'Régénérer les codes'}
          </Button>
        </div>
      )}

      {error && <p className="mt-3 text-sm text-negative">{error}</p>}
    </Card>
  );
}

function RecoveryCodesBox({ codes, onDismiss }: { codes: string[]; onDismiss: () => void }) {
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
      <p className="text-sm font-medium text-brand">
        Conservez ces codes de récupération en lieu sûr. Ils ne seront plus jamais affichés et les
        anciens codes ne sont plus valides.
      </p>
      <p className="mt-1 text-xs text-ink-soft">
        Chaque code ne fonctionne qu'une seule fois, en remplacement de votre application
        d'authentification.
      </p>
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
        <Button onClick={copy}>{copied ? 'Copié' : 'Copier'}</Button>
        <Button variant="outline" onClick={download}>
          Télécharger
        </Button>
        <Button variant="ghost" onClick={onDismiss}>
          J'ai sauvegardé mes codes
        </Button>
      </div>
    </div>
  );
}
