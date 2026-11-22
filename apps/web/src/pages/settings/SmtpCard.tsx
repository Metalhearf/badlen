import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { countInput } from '../../lib/decimal';
import { Button, Card, Refusal, Switch, TextField } from '../../components/ui';
import { useRefusalFocus } from '../../lib/useRefusalFocus';

export interface SmtpStatus {
  source: 'environment' | 'database' | null;
  settings: {
    host: string;
    port: number;
    secure: boolean;
    user: string | null;
    from: string;
  } | null;
  passwordSet: boolean;
  passwordReadable: boolean;
}

/**
 * Where a self-hoster types the one server this product talks to, and tries it before
 * trusting it.
 *
 * The badge beside the title names where the active server comes from. The server's
 * environment wins, so while it sets one the card only shows it and says how to hand
 * control back to this screen.
 *
 * The password is write-only, like a provider key: the field is empty whatever is
 * stored, an empty save keeps what is there, and nothing in the payload that drew this
 * card ever carried it.
 */
export function SmtpCard({ status }: { status: SmtpStatus }) {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();
  const [host, setHost] = useState(status.settings?.host ?? '');
  const [port, setPort] = useState(String(status.settings?.port ?? 587));
  const [secure, setSecure] = useState(status.settings?.secure ?? false);
  const [user, setUser] = useState(status.settings?.user ?? '');
  const [from, setFrom] = useState(status.settings?.from ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState<string | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: qk.adminSettings() });
  const [form, refused] = useRefusalFocus();
  const failed = (e: unknown) => {
    setError(e instanceof ApiError ? e.message : t('common:actionError'));
    refused();
  };
  const starting = () => {
    setError(null);
    setTried(null);
  };

  const save = useMutation({
    mutationFn: () =>
      api.put('/admin/smtp', {
        host: host.trim(),
        port: countInput(port),
        secure,
        user: user.trim(),
        from: from.trim(),
        password,
      }),
    onSuccess: () => {
      setPassword('');
      void refresh();
    },
    onError: failed,
  });

  const test = useMutation({
    mutationFn: () => api.post<{ sent: boolean; to: string }>('/admin/smtp/test'),
    onSuccess: (res) => setTried(res.to),
    onError: failed,
  });

  const busy = save.isPending || test.isPending;
  const fromEnvironment = status.source === 'environment';
  const badge =
    status.source === 'database'
      ? { className: 'bg-brand-soft font-medium text-brand', text: t('admin.smtp.sourceSaved') }
      : status.source === 'environment'
        ? { className: 'bg-surface-2 font-medium text-ink-soft', text: t('admin.smtp.sourceEnv') }
        : { className: 'bg-surface-2 text-ink-faint', text: t('admin.smtp.sourceNone') };

  return (
    <Card className="animate-rise">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="admin-smtp" className="font-display text-lg tracking-tight">
          {t('admin.smtp.title')}
        </h2>
        <span className={clsx('rounded-full px-2 py-0.5 text-xs', badge.className)}>
          {badge.text}
        </span>
      </div>
      <p className="mt-1 text-sm text-ink-soft">{t('admin.smtp.description')}</p>
      {fromEnvironment && status.settings && (
        <>
          <p className="mt-2 text-sm text-ink-soft">{t('admin.smtp.setByEnvironment')}</p>
          <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            {(
              [
                ['host', status.settings.host],
                ['port', String(status.settings.port)],
                ['from', status.settings.from],
                ['user', status.settings.user ?? '—'],
                ['secure', t(status.settings.secure ? 'admin.smtp.yes' : 'admin.smtp.no')],
              ] as const
            ).map(([key, value]) => (
              <div key={key} className="contents">
                <dt className="text-ink-soft">{t(`admin.smtp.${key}`)}</dt>
                <dd className="break-all">{value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {status.passwordSet && !status.passwordReadable && (
        <p role="alert" className="mt-2 text-sm text-negative">
          {t('admin.smtp.passwordUnreadable')}
        </p>
      )}

      <form
        ref={form}
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          starting();
          save.mutate();
        }}
      >
        {!fromEnvironment && (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <TextField
              id="smtp-host"
              label={t('admin.smtp.host')}
              value={host}
              onChange={(e) => setHost(e.target.value)}
              required
              placeholder="smtp.example.net"
              spellCheck={false}
              autoComplete="off"
            />
            <TextField
              id="smtp-port"
              label={t('admin.smtp.port')}
              inputMode="numeric"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              spellCheck={false}
              autoComplete="off"
            />
            <TextField
              id="smtp-from"
              label={t('admin.smtp.from')}
              type="email"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              required
              placeholder="badlen@example.net"
              spellCheck={false}
              autoComplete="off"
            />
            <TextField
              id="smtp-user"
              label={t('admin.smtp.user')}
              value={user}
              onChange={(e) => setUser(e.target.value)}
              info={t('admin.smtp.userHelp')}
              spellCheck={false}
              autoComplete="off"
            />
            <TextField
              id="smtp-password"
              label={t('admin.smtp.password')}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={status.passwordSet ? t('admin.smtp.passwordKept') : ''}
              info={t('admin.smtp.passwordHelp')}
              spellCheck={false}
              autoComplete="new-password"
            />
            <div className="flex items-center gap-3">
              <Switch checked={secure} onChange={setSecure} labelledBy="admin-smtp-secure" />
              <div className="min-w-0">
                <span id="admin-smtp-secure" className="text-sm font-medium">
                  {t('admin.smtp.secure')}
                </span>
                <p className="text-xs text-ink-soft">{t('admin.smtp.secureHelp')}</p>
              </div>
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-3">
          {!fromEnvironment && (
            <Button type="submit" busy={save.isPending} disabled={test.isPending}>
              {t('admin.smtp.save')}
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => {
              starting();
              test.mutate();
            }}
            busy={test.isPending}
            disabled={(busy && !test.isPending) || status.source === null}
          >
            {test.isPending ? t('admin.smtp.testing') : t('admin.smtp.test')}
          </Button>
        </div>

        {/* The server's own refusal, verbatim after a sentence naming the kind of
          failure. An operator who typed the wrong port reads it here and not in a log
          they would have to go and find. */}
        {error && <Refusal className="mt-3 whitespace-pre-wrap">{error}</Refusal>}
        {tried && (
          <p role="status" className="mt-3 text-sm text-positive">
            {t('admin.smtp.testSent', { to: tried })}
          </p>
        )}
      </form>
    </Card>
  );
}
