import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { RELAY_SILENCE_DAYS } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { spellDate } from '../../lib/date';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { Button, Card, CardSkeleton, Refusal, Select, TextField } from '../../components/ui';
import { DemoLock } from '../../components/DemoLock';
import { failureOf, LoadError } from '../../components/LoadError';
import { useAuth } from '../../auth/AuthProvider';
import { SecondFactorFields, useSecondFactor } from './SecondFactor';
import { CodePaper } from './CodePaper';

export interface RelayStatus {
  available: { mail: boolean; link: boolean };
  relay: {
    relativeName: string;
    relativeEmail: string;
    confirmedAt: string | null;
    withCode: boolean;
    withExport: boolean;
    silenceDays: number;
    codeReadable: boolean;
    phase: 'waiting' | 'held' | 'armed' | 'sent' | 'closed';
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
  const [form, setForm] = useState<Mode | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [how, setHow] = useState(false);
  const [allEvents, setAllEvents] = useState(false);
  const failure = failureOf(status);
  if (failure) return <LoadError {...failure} />;
  if (!status.data) return <CardSkeleton lines={4} />;
  const { available, relay, events } = status.data;
  const ready = available.mail && available.link;
  const silence = relay?.silenceDays ?? 90;

  const state = !relay ? 'off' : relay.phase === 'closed' ? 'sent' : relay.phase;

  return (
    <Card className="animate-rise">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="font-display text-lg tracking-tight">{t('relay.title')}</h2>
        <span className="text-xs text-ink-faint">{t(`relay.state.${state}`)}</span>
      </div>
      <p className="text-sm text-ink-soft">{t('relay.intro', { days: silence })}</p>
      <Button
        variant="ghost"
        size="sm"
        className="-ml-3"
        aria-expanded={how}
        onClick={() => setHow((v) => !v)}
      >
        {t('relay.how')}
      </Button>
      {how && (
        <div className="flex flex-col gap-2 text-sm text-ink-soft">
          <p>{t('relay.howCalendar', { total: silence + REMINDER_DAYS })}</p>
          <p>{t('relay.machine')}</p>
        </div>
      )}

      {!ready && (
        <ul className="mt-4 flex flex-col gap-1 rounded-[var(--radius-sm)] bg-surface-2 p-4 text-sm text-ink-soft">
          {!available.mail && <li>{t('relay.noMail')}</li>}
          {!available.link && <li>{t('relay.localOnly')}</li>}
          <li>{t('relay.letterStill')}</li>
        </ul>
      )}

      {code && relay && (
        <CodePaper
          code={code}
          relative={relay.relativeName}
          withExport={relay.withExport}
          onClose={() => setCode(null)}
        />
      )}

      {relay && (
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm sm:gap-x-6">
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
            {relay.phase === 'waiting'
              ? t('relay.nextWaiting', { name: relay.relativeName })
              : relay.phase === 'held'
                ? t('relay.nextHeld', { email: relay.relativeEmail })
                : relay.sendOn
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
          <dt className="text-ink-faint">{t('relay.export')}</dt>
          <dd>{relay.withExport ? t('relay.exportOn') : t('relay.exportOff')}</dd>
          <dt className="text-ink-faint">{t('relay.checked')}</dt>
          <dd>{relay.checkedAt ? spellDate(relay.checkedAt) : t('relay.notChecked')}</dd>
        </dl>
      )}

      {/* Nothing to lock while no mail server is set and no relay exists: the veil would hang over empty space. */}
      {(relay || ready) && (
        <DemoLock className="mt-4">
          {form ? (
            <RelayForm
              mode={form}
              relay={relay}
              onDone={(drawn) => {
                setTried(form === 'trial' && drawn !== undefined);
                setForm(null);
                setCode(drawn ?? null);
              }}
            />
          ) : (
            <div className="flex flex-wrap justify-end gap-3 max-sm:grid max-sm:grid-cols-2 max-sm:gap-2 max-sm:[&>button:last-child:nth-of-type(odd)]:col-span-2">
              {tried && (
                <p
                  role="status"
                  className="mr-auto self-center text-sm text-ink-soft max-sm:col-span-2"
                >
                  {t('relay.trialSent')}
                </p>
              )}
              {relay && (
                <Button variant="danger" onClick={() => setForm('stop')}>
                  {t('relay.stop')}
                </Button>
              )}
              {relay && ready && (
                <Button variant="outline" onClick={() => setForm('trial')}>
                  {t('relay.trial')}
                </Button>
              )}
              {relay?.withCode && (
                <Button variant="outline" onClick={() => setForm('paper')}>
                  {t('relay.paper')}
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
      )}

      {events.length > 0 && (
        <div className="mt-5 border-t border-line pt-4">
          <h3 className="font-display text-sm font-medium tracking-tight">{t('relay.journal')}</h3>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {(allEvents ? events : events.slice(0, JOURNAL_SHOWN)).map((e, i) => (
              <li key={i} className="flex gap-3">
                <span className="tnum shrink-0 text-ink-faint">{spellDate(e.at)}</span>
                <span className="min-w-0 break-words text-ink-soft">
                  {t(`relay.event.${e.kind}`, { detail: e.detail ?? '' })}
                </span>
              </li>
            ))}
          </ul>
          {events.length > JOURNAL_SHOWN && (
            <Button
              variant="ghost"
              size="sm"
              className="-ml-3"
              aria-expanded={allEvents}
              onClick={() => setAllEvents((v) => !v)}
            >
              {allEvents
                ? t('relay.journalFewer')
                : t('relay.journalAll', { count: events.length })}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

const JOURNAL_SHOWN = 3;
// From the first reminder to the letter: 3, 4, 7 and 7 days.
const REMINDER_DAYS = 21;
type Mode = 'setup' | 'stop' | 'trial' | 'paper';
const SUBMIT = {
  setup: 'relay.confirm',
  stop: 'relay.stop',
  trial: 'relay.trialSend',
  paper: 'relay.paperShow',
} as const;

function RelayForm({
  mode,
  relay,
  onDone,
}: {
  mode: Mode;
  relay: RelayStatus['relay'];
  onDone: (code?: string | null) => void;
}) {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();
  const [name, setName] = useState(relay?.relativeName ?? '');
  const [email, setEmail] = useState(relay?.relativeEmail ?? '');
  const [useCode, setUseCode] = useState(relay?.withCode ?? false);
  const [withExport, setWithExport] = useState(relay?.withExport ?? false);
  const [silence, setSilence] = useState(String(relay?.silenceDays ?? 90));
  // A code this instance cannot read any more can only be replaced.
  const [renew, setRenew] = useState(relay?.codeReadable === false);
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [formRef, refused] = useRefusalFocus();
  const factor = useSecondFactor();
  const { user } = useAuth();

  const send = useMutation({
    mutationFn: () => {
      const proved = { password, ...factor.proof };
      if (mode === 'stop') return api.del('/hand-over/relay', proved).then(() => null);
      if (mode === 'trial') return api.post('/hand-over/relay/trial', proved).then(() => null);
      if (mode === 'paper')
        return api
          .post<{ code: string }>('/hand-over/relay/code', { ...proved, renew })
          .then((r) => r.code);
      return api
        .put<{ code: string | null }>('/hand-over/relay', {
          relativeName: name,
          relativeEmail: email,
          useCode,
          withExport: useCode && withExport,
          silenceDays: Number(silence),
          ...proved,
        })
        .then((r) => r.code);
    },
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
    password.length > 0 && factor.ready && (mode !== 'setup' || (name.trim() && email.trim()));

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
              autoComplete="off"
            />
            <TextField
              id="relay-email"
              label={t('relay.email')}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              spellCheck={false}
              autoComplete="off"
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
          <label className="flex cursor-pointer items-start gap-2.5 text-sm has-disabled:cursor-default pointer-coarse:min-h-11">
            <input
              type="checkbox"
              className="mt-0.5 accent-[var(--brand)]"
              checked={useCode && withExport}
              disabled={!useCode}
              onChange={(e) => setWithExport(e.target.checked)}
            />
            <span>
              <span className="block text-ink">{t('relay.withExport')}</span>
              <span className="block text-xs text-ink-faint">
                {useCode ? t('relay.withExportWhy') : t('relay.withExportNeedsCode')}
              </span>
            </span>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('relay.silence')}
            </span>
            <Select
              ariaLabel={t('relay.silence')}
              value={silence}
              onChange={setSilence}
              options={RELAY_SILENCE_DAYS.map((d) => ({
                value: String(d),
                label: t('relay.silenceDays', { days: d }),
              }))}
            />
            <span className="mt-1.5 block text-xs text-ink-faint">
              {t('relay.silenceSends', {
                date: spellDate(
                  new Date(
                    Date.now() + (Number(silence) + REMINDER_DAYS) * 86_400_000,
                  ).toISOString(),
                ),
              })}
            </span>
            {silence === '180' && (
              <span className="mt-1 block text-xs text-gold">{t('relay.silenceLong')}</span>
            )}
          </label>
        </>
      ) : mode === 'paper' ? (
        <>
          <p className="text-sm text-ink-soft">{t('relay.paperWhy')}</p>
          {(relay?.phase === 'waiting' || relay?.phase === 'held' || relay?.phase === 'armed') && (
            <label className="flex cursor-pointer items-start gap-2.5 text-sm has-disabled:cursor-default pointer-coarse:min-h-11">
              <input
                type="checkbox"
                className="mt-0.5 accent-[var(--brand)]"
                checked={renew}
                disabled={!relay.codeReadable}
                onChange={(e) => setRenew(e.target.checked)}
              />
              <span>
                <span className="block text-ink">{t('relay.renew')}</span>
                <span className="block text-xs text-ink-faint">
                  {t('relay.renewWhy', { name: relay.relativeName })}
                </span>
              </span>
            </label>
          )}
        </>
      ) : (
        <p className="text-sm text-ink-soft">
          {mode === 'stop'
            ? t('relay.stopWhy')
            : t('relay.trialWhy', { name: relay?.relativeName, email: user?.email })}
        </p>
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
        <Button variant="ghost" onClick={() => onDone()} disabled={send.isPending}>
          {t('relay.cancel')}
        </Button>
        <Button
          type="submit"
          variant={mode === 'stop' ? 'danger' : 'primary'}
          disabled={!ready}
          busy={send.isPending}
        >
          {t(mode === 'paper' && renew ? 'relay.paperRenew' : SUBMIT[mode])}
        </Button>
      </div>
    </form>
  );
}
