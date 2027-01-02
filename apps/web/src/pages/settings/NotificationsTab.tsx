import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import {
  Button,
  Card,
  CardSkeleton,
  Chip,
  Refusal,
  Saved,
  Switch,
  TextField,
} from '../../components/ui';

const CHANNELS = ['ntfy', 'webhook', 'email'] as const;
const EVENTS = ['bank', 'sync', 'low', 'price', 'big', 'month'] as const;
type Channel = (typeof CHANNELS)[number];
type EventId = (typeof EVENTS)[number];

export interface NotificationSettings {
  active: boolean;
  channel: Channel;
  target: string;
  amounts: boolean;
  events: Record<EventId, boolean>;
  lowBalance: number;
  bigExpense: number;
}

const euros = (text: string): number | null => {
  const n = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null;
};

export function NotificationsTab() {
  const { data } = useQuery({
    queryKey: qk.notifications(),
    queryFn: () => api.get<NotificationSettings>('/notifications'),
  });
  if (!data) return <CardSkeleton lines={4} />;
  return <NotificationsForm saved={data} />;
}

function NotificationsForm({ saved }: { saved: NotificationSettings }) {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();
  const [form, setForm] = useState(saved);
  const [thresholds, setThresholds] = useState({
    low: String(saved.lowBalance),
    big: String(saved.bigExpense),
  });
  const [error, setError] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [notice, setNotice] = useState<'saved' | 'tested' | null>(null);
  const [formRef, refused] = useRefusalFocus();

  const failed = (e: unknown, where: 'save' | 'test' = 'save') => {
    setNotice(null);
    const text = e instanceof ApiError ? e.message : t('common:actionError');
    if (where === 'test') setTestError(text);
    else setError(text);
    refused();
  };

  const save = useMutation({
    mutationFn: (body: NotificationSettings) =>
      api.put<NotificationSettings>('/notifications', body),
    onSuccess: (next) => {
      qc.setQueryData(qk.notifications(), next);
      setNotice('saved');
    },
    onError: (e) => failed(e),
  });

  const test = useMutation({
    mutationFn: () =>
      api.post('/notifications/test', { channel: form.channel, target: form.target.trim() }),
    onSuccess: () => setNotice('tested'),
    onError: (e) => failed(e, 'test'),
  });

  const busy = save.isPending || test.isPending;
  const isEmail = form.channel === 'email';
  const set = <K extends keyof NotificationSettings>(key: K, value: NotificationSettings[K]) => {
    setNotice(null);
    setForm((f) => ({ ...f, [key]: value }));
  };

  const submit = () => {
    setError(null);
    setTestError(null);
    // A threshold whose event is off is not on screen to correct: it keeps the saved one.
    const low = euros(thresholds.low) ?? (form.events.low ? null : saved.lowBalance);
    const big = euros(thresholds.big) ?? (form.events.big ? null : saved.bigExpense);
    if (low === null || big === null) {
      failed(new ApiError(0, t('notifications.thresholdInvalid')));
      return;
    }
    save.mutate({ ...form, lowBalance: low, bigExpense: big });
  };

  return (
    <form
      ref={formRef}
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) submit();
      }}
    >
      <Card>
        <h2 className="font-display text-lg tracking-tight">{t('notifications.whereTitle')}</h2>
        <p className="mt-1 mb-4 text-sm text-ink-soft">{t('notifications.whereBody')}</p>

        <div className="flex items-start justify-between gap-4 pb-4">
          <p id="nt-active" className="text-sm text-ink">
            {t('notifications.active')}
          </p>
          <Switch checked={form.active} onChange={(v) => set('active', v)} labelledBy="nt-active" />
        </div>

        <div
          role="group"
          aria-label={t('notifications.channel')}
          className="flex w-fit gap-1 rounded-[var(--radius-sm)] field-border control-fill border bg-surface p-0.5"
        >
          {CHANNELS.map((c) => (
            <Chip
              key={c}
              active={form.channel === c}
              aria-pressed={form.channel === c}
              onClick={() => set('channel', c)}
            >
              {t(`notifications.channels.${c}`)}
            </Chip>
          ))}
        </div>

        {isEmail ? (
          <p className="mt-4 text-sm text-ink-soft">{t('notifications.emailBody')}</p>
        ) : (
          <div className="mt-4">
            <TextField
              id="notifications-target"
              label={t('notifications.target')}
              value={form.target}
              onChange={(e) => set('target', e.target.value)}
              placeholder={t(`notifications.placeholder.${form.channel}`)}
              info={t(`notifications.targetHelp.${form.channel}`)}
              inputMode="url"
              spellCheck={false}
              autoComplete="off"
            />
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            busy={test.isPending}
            disabled={save.isPending}
            onClick={() => {
              setTestError(null);
              setNotice(null);
              test.mutate();
            }}
          >
            {t('notifications.test')}
          </Button>
          {notice === 'tested' && <Saved>{t('notifications.tested')}</Saved>}
        </div>
        {testError && (
          <div className="mt-3">
            <Refusal>{testError}</Refusal>
          </div>
        )}

        <div className="mt-4 flex items-start justify-between gap-4 border-t border-line pt-4">
          <div>
            <p id="nt-amounts" className="text-sm text-ink">
              {t('notifications.amounts')}
            </p>
            <p className="mt-0.5 text-xs text-ink-faint">{t('notifications.amountsHelp')}</p>
          </div>
          <Switch
            checked={form.amounts}
            onChange={(v) => set('amounts', v)}
            labelledBy="nt-amounts"
          />
        </div>
      </Card>

      <Card>
        <h2 className="font-display text-lg tracking-tight">{t('notifications.whenTitle')}</h2>
        <ul className="mt-3 divide-y divide-line">
          {EVENTS.map((id) => {
            const threshold = id === 'low' || id === 'big' ? id : null;
            return (
              <li key={id} className="flex items-start justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p id={`nt-${id}`} className="text-sm text-ink">
                    {t(`notifications.events.${id}.title`)}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-faint">
                    {t(`notifications.events.${id}.help`)}
                  </p>
                  {threshold && form.events[id] && (
                    <div className="mt-2 max-w-40">
                      <TextField
                        id={`nt-threshold-${threshold}`}
                        label={t('notifications.threshold')}
                        inputMode="decimal"
                        dense
                        value={thresholds[threshold]}
                        onChange={(e) => {
                          setNotice(null);
                          setThresholds({ ...thresholds, [threshold]: e.target.value });
                        }}
                        trailing="€"
                        autoComplete="off"
                      />
                    </div>
                  )}
                </div>
                <Switch
                  checked={form.events[id]}
                  onChange={(v) => set('events', { ...form.events, [id]: v })}
                  labelledBy={`nt-${id}`}
                />
              </li>
            );
          })}
        </ul>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" busy={save.isPending} disabled={test.isPending}>
          {t('notifications.save')}
        </Button>
        {notice === 'saved' && <Saved>{t('notifications.savedNotice')}</Saved>}
      </div>
      {error && <Refusal>{error}</Refusal>}
    </form>
  );
}
