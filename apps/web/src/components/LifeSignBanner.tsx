import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { spellDate } from '../lib/date';
import { useAuth } from '../auth/AuthProvider';
import { relayQuery } from '../pages/settings/RelayCard';

/** A week before the relay writes, every page asks first: nobody using Badlen should wait for a mail. */
export function LifeSignBanner() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const qc = useQueryClient();
  const status = useQuery({ ...relayQuery, enabled: user != null && !user.isDemo });
  const alive = useMutation({
    mutationFn: () => api.post('/hand-over/alive'),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.relay() }),
  });
  const relay = status.data?.relay;
  if (!relay?.askAlive || !relay.sendOn) return null;

  return (
    <div
      role="status"
      className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[var(--radius-sm)] border bg-surface-2 px-4 py-3"
    >
      <p className="text-sm text-ink">
        <span className="font-medium">{t('lifeSign.title')}</span>{' '}
        <span className="text-ink-soft">
          {t('lifeSign.body', { name: relay.relativeName, date: spellDate(relay.sendOn) })}
        </span>
      </p>
      <button
        type="button"
        onClick={() => !alive.isPending && alive.mutate()}
        aria-disabled={alive.isPending || undefined}
        className="shrink-0 rounded-[var(--radius-sm)] border px-3 py-1.5 text-sm text-ink hover:bg-surface pointer-coarse:min-h-9"
      >
        {t('lifeSign.button')}
      </button>
    </div>
  );
}
