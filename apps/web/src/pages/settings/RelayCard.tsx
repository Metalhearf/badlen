import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { spellDate } from '../../lib/date';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { Button, Card, CardSkeleton, Refusal, TextField } from '../../components/ui';
import { DemoLock } from '../../components/DemoLock';
import { SecondFactorFields, useSecondFactor } from './SecondFactor';

export interface RelayStatus {
  available: { mail: boolean; link: boolean };
  relay: {
    relativeName: string;
    relativeEmail: string;
    confirmedAt: string | null;
    withCode: boolean;
    codeReadable: boolean;
    stage: number;
    lastAliveAt: string;
    checkedAt: string | null;
    sendOn: string | null;
    onlineUntil: string | null;
    askAlive: boolean;
  } | null;
  events: { at: string; kind: string; detail: string | null }[];
}

export const relayQuery = {
  queryKey: qk.relay(),
  queryFn: () => api.get<RelayStatus>('/hand-over/relay'),
};

export function RelayCard() {
  const { t } = useTranslation('settings');
  const status = useQuery(relayQuery);
  const [form, setForm] = useState<'setup' | 'stop' | null>(null);
  const [code, setCode] = useState<string | null>(null);
  if (!status.data) return <CardSkeleton lines={4} />;
  const { available, relay, events } = status.data;
  const ready = available.mail && available.link;

  const state = !relay
    ? 'off'
    : relay.stage >= 5
      ? 'sent'
      : relay.confirmedAt
        ? 'armed'
        : 'waiting';

  return (
    <Card className="animate-rise">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="font-display text-lg tracking-tight">{t('relay.title')}</h2>
        <span className="text-xs text-ink-faint">{t(`relay.state.${state}`)}</span>
      </div>
      <p className="text-sm text-ink-soft">{t('relay.intro')}</p>

      {!ready && (
        <ul className="mt-4 flex flex-col gap-1 rounded-[var(--radius-sm)] bg-surface-2 p-4 text-sm text-ink-soft">
          {!available.mail && <li>{t('relay.noMail')}</li>}
          {!available.link && <li>{t('relay.localOnly')}</li>}
          <li>{t('relay.letterStill')}</li>
        </ul>
      )}

      {code && (
        <div className="mt-4 rounded-[var(--radius-sm)] bg-surface-2 p-4">
          <p className="text-sm font-medium text-ink">{t('relay.codeOnce')}</p>
          <p className="tnum mt-2 font-mono text-xl tracking-wider break-all text-ink">{code}</p>
          <p className="mt-2 text-sm text-ink-soft">
            {t('relay.codeHandOver', { name: relay?.relativeName })}
          </p>
          <Button className="mt-3" variant="outline" onClick={() => setCode(null)}>
            {t('relay.codeKept')}
          </Button>
        </div>
      )}

      {relay && (
        <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm max-sm:grid-cols-1">
          <dt className="text-ink-faint">{t('relay.relative')}</dt>
          <dd>
            <span className="break-words">
              {relay.relativeName} · {relay.relativeEmail}
            </span>
            <span className="block text-xs text-ink-faint">
              {relay.confirmedAt
                ? t('relay.confirmed', { date: spellDate(relay.confirmedAt) })
                : t('relay.unconfirmed')}
            </span>
          </dd>
          <dt className="text-ink-faint">{t('relay.lastAlive')}</dt>
          <dd>{spellDate(relay.lastAliveAt)}</dd>
          <dt className="text-ink-faint">{t('relay.next')}</dt>
          <dd>
            {relay.sendOn
              ? t('relay.sendOn', { date: spellDate(relay.sendOn), name: relay.relativeName })
              : relay.onlineUntil
                ? t('relay.sent', { date: spellDate(relay.onlineUntil) })
                : t('relay.closed')}
          </dd>
          <dt className="text-ink-faint">{t('relay.code')}</dt>
          <dd>
            {!relay.withCode
              ? t('relay.noCode')
              : relay.codeReadable
                ? t('relay.withCode')
                : t('relay.codeLost')}
          </dd>
          <dt className="text-ink-faint">{t('relay.checked')}</dt>
          <dd>{relay.checkedAt ? spellDate(relay.checkedAt) : t('relay.notChecked')}</dd>
        </dl>
      )}

      <p className="mt-4 text-xs text-ink-faint">{t('relay.machine')}</p>

      <DemoLock className="mt-4">
        {form ? (
          <RelayForm
            mode={form}
            relay={relay}
            onDone={(drawn) => {
              setForm(null);
              setCode(drawn ?? null);
            }}
          />
        ) : (
          <div className="mt-4 flex flex-wrap justify-end gap-3">
            {relay && (
              <Button variant="danger" onClick={() => setForm('stop')}>
                {t('relay.stop')}
              </Button>
            )}
            {ready && (
              <Button variant={relay ? 'outline' : 'primary'} onClick={() => setForm('setup')}>
                {relay ? t('relay.change') : t('relay.setUp')}
              </Button>
            )}
          </div>
        )}
      </DemoLock>

      {events.length > 0 && (
        <div className="mt-5 border-t border-line pt-4">
          <h3 className="font-display text-sm font-medium tracking-tight">{t('relay.journal')}</h3>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {events.map((e, i) => (
              <li key={i} className="flex gap-3">
                <span className="tnum shrink-0 text-ink-faint">{spellDate(e.at)}</span>
                <span className="min-w-0 break-words text-ink-soft">
                  {t(`relay.event.${e.kind}`, { detail: e.detail ?? '' })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function RelayForm({
  mode,
  relay,
  onDone,
}: {
  mode: 'setup' | 'stop';
  relay: RelayStatus['relay'];
  onDone: (code?: string | null) => void;
}) {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();
  const [name, setName] = useState(relay?.relativeName ?? '');
  const [email, setEmail] = useState(relay?.relativeEmail ?? '');
  const [useCode, setUseCode] = useState(relay?.withCode ?? false);
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [formRef, refused] = useRefusalFocus();
  const factor = useSecondFactor();

  const send = useMutation({
    mutationFn: () =>
      mode === 'stop'
        ? api.del('/hand-over/relay', { password, ...factor.proof }).then(() => null)
        : api
            .put<{ code: string | null }>('/hand-over/relay', {
              relativeName: name,
              relativeEmail: email,
              useCode,
              password,
              ...factor.proof,
            })
            .then((r) => r.code),
    onSuccess: async (code) => {
      await qc.invalidateQueries({ queryKey: qk.relay() });
      onDone(code);
    },
    onError: (e) => {
      setErr(e instanceof ApiError ? e.message : t('common:actionError'));
      refused();
    },
  });

  const ready =
    password.length > 0 && factor.ready && (mode === 'stop' || (name.trim() && email.trim()));

  return (
    <form
      ref={formRef}
      className="mt-4 flex flex-col gap-4 rounded-[var(--radius-sm)] bg-surface-2 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !send.isPending) send.mutate();
      }}
    >
      {mode === 'setup' ? (
        <>
          <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
            <TextField
              id="relay-name"
              label={t('relay.name')}
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
            />
            <TextField
              id="relay-email"
              label={t('relay.email')}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              spellCheck={false}
            />
          </div>
          <p className="text-sm text-ink-soft">{t('relay.inviteWhy')}</p>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm pointer-coarse:min-h-11">
            <input
              type="checkbox"
              className="mt-0.5 accent-[var(--brand)]"
              checked={useCode}
              onChange={(e) => setUseCode(e.target.checked)}
            />
            <span>
              <span className="block text-ink">{t('relay.useCode')}</span>
              <span className="block text-xs text-ink-faint">{t('relay.useCodeWhy')}</span>
            </span>
          </label>
        </>
      ) : (
        <p className="text-sm text-ink-soft">{t('relay.stopWhy')}</p>
      )}
      <div className="max-w-sm">
        <TextField
          id="relay-password"
          type="password"
          label={t('relay.password')}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />
      </div>
      <SecondFactorFields id="relay" state={factor} />
      <div className="flex flex-wrap items-center justify-end gap-3">
        {err && <Refusal>{err}</Refusal>}
        <Button variant="ghost" onClick={() => onDone()}>
          {t('relay.cancel')}
        </Button>
        <Button
          type="submit"
          variant={mode === 'stop' ? 'danger' : 'primary'}
          disabled={!ready}
          busy={send.isPending}
        >
          {mode === 'stop' ? t('relay.stop') : t('relay.confirm')}
        </Button>
      </div>
    </form>
  );
}
