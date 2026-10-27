import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LIFE_EVENT_NOTE_MAX,
  ymd,
  type TimelineItem,
  type TimelineResponse,
  type TimelineSuggestion,
} from '@badlen/shared';
import { Button, Card, CardSkeleton, SectionTitle } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { RowIconButton } from '../components/RowIconButton';
import { ConfirmDeleteDialog } from '../components/ConfirmDeleteDialog';
import {
  IconEdit,
  IconEyeOff,
  IconPlus,
  IconTrash,
  TIMELINE_CATEGORY_ICON,
} from '../components/icons';
import { Frise } from '../components/timeline/Frise';
import { Chronology } from '../components/timeline/Chronology';
import { EventDialog } from '../components/timeline/EventDialog';
import { AddMarkerHere, draftEvent } from '../components/timeline/AddMarkerHere';
import { formatEur } from '../lib/format';
import { MoneyText } from '../lib/privacy';
import { api, ApiError } from '../lib/api';
import { qk } from '../lib/queryKeys';
import type { AccountRow } from '../lib/accounts';
import {
  delayText,
  formatPrecise,
  itemLabel,
  monthsFromNow,
  typeLabel,
  useTimeline,
  whenText,
} from '../lib/timeline';

/** The dates that shaped the reader's wealth and the ones ahead: tiles, frise, chronology. */
export function Parcours() {
  const { t } = useTranslation('timeline');
  const qc = useQueryClient();
  const { data, error, refetch } = useTimeline();
  const { data: accounts } = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  const today = ymd(new Date());
  // `null` closed, `'new'` a blank form, an item the one being corrected.
  const [editing, setEditing] = useState<TimelineItem | 'new' | null>(null);
  const [deleting, setDeleting] = useState<TimelineItem | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const answered = (fresh: TimelineResponse) => {
    setActionError(null);
    qc.setQueryData(qk.timeline(), fresh);
  };
  const refused = (e: unknown) =>
    setActionError(e instanceof ApiError ? e.message : t('common:actionError'));
  const remove = useMutation({
    mutationFn: (item: TimelineItem) =>
      api.del<TimelineResponse>(`/timeline/events/${item.key.replace(/^event:/, '')}`),
    onSuccess: (fresh) => {
      answered(fresh);
      setDeleting(null);
    },
    onError: refused,
  });
  // A derived item is corrected at its source; here the reader can only stop seeing it.
  const hide = useMutation({
    mutationFn: (keys: string[]) => api.patch('/auth/me/preferences', { hiddenTimeline: keys }),
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: qk.timeline() });
    },
    onError: refused,
  });

  if (error) return <LoadError onRetry={() => void refetch()} />;
  const items = data?.items.filter((i) => !i.hidden) ?? [];
  const hiddenKeys = data?.items.filter((i) => i.hidden).map((i) => i.key) ?? [];

  const actions = (item: TimelineItem) => {
    const label = itemLabel(t, item);
    return item.source === 'stated' ? (
      <>
        <RowIconButton label={t('list.edit', { label })} onClick={() => setEditing(item)}>
          <IconEdit width={16} height={16} />
        </RowIconButton>
        <RowIconButton label={t('list.delete', { label })} danger onClick={() => setDeleting(item)}>
          <IconTrash width={16} height={16} />
        </RowIconButton>
      </>
    ) : (
      <RowIconButton
        label={t('list.hide', { label })}
        onClick={() => hide.mutate([...hiddenKeys, item.key])}
      >
        <IconEyeOff width={16} height={16} />
      </RowIconButton>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl tracking-tight">{t('title')}</h1>
          <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
        </div>
        <Button onClick={() => setEditing('new')}>
          <IconPlus width={16} height={16} />
          {t('add')}
        </Button>
      </header>

      {actionError && (
        <p role="alert" className="text-sm text-negative">
          {actionError}
        </p>
      )}

      {!data ? (
        <CardSkeleton lines={6} />
      ) : items.length === 0 && hiddenKeys.length === 0 ? (
        <Card>
          <h2 className="font-display text-lg tracking-tight">{t('empty.title')}</h2>
          <p className="mt-1 text-sm text-ink-soft">{t('empty.help')}</p>
        </Card>
      ) : (
        <>
          <div className="flex flex-col gap-5">
            <Upcoming items={items} today={today} />
            <div className="max-sm:order-first">
              <Frise items={items} birthDate={data.birthDate} today={today} />
            </div>
          </div>
          {data.suggestions.length > 0 && <Suggestions suggestions={data.suggestions} />}
          <Chronology
            items={items}
            today={today}
            actions={actions}
            footer={
              hiddenKeys.length > 0 && (
                <p className="mt-4 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
                  {t('list.hidden', { count: hiddenKeys.length })}
                  <Button variant="ghost" size="sm" onClick={() => hide.mutate([])}>
                    {t('list.showAll')}
                  </Button>
                </p>
              )
            }
          />
        </>
      )}

      {editing && (
        <EventDialog
          event={editing === 'new' ? null : editing}
          accounts={accounts ?? []}
          onClose={() => setEditing(null)}
          onSaved={answered}
        />
      )}
      {deleting && (
        <ConfirmDeleteDialog
          title={t('list.deleteTitle')}
          name={itemLabel(t, deleting)}
          facts={whenText(t, deleting)}
          bodySuffix={t('list.deleteBody')}
          confirmLabel={t('list.deleteConfirm')}
          pendingLabel={t('list.deletePending')}
          error={remove.isError ? actionError : null}
          pending={remove.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={() => remove.mutate(deleting)}
        />
      )}
    </div>
  );
}

/** Large one-off expenses, each one click from the form with its date and label filled in. */
function Suggestions({ suggestions }: { suggestions: TimelineSuggestion[] }) {
  const { t } = useTranslation('timeline');
  return (
    <Card>
      <SectionTitle title={t('suggestions.title')} />
      <p className="mt-1 text-sm text-ink-soft">{t('suggestions.help')}</p>
      <ul className="mt-3 divide-y divide-line">
        {suggestions.map((s) => (
          <li key={s.transactionId} className="flex items-center gap-3 py-2">
            <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:gap-3">
              <span className="text-xs text-ink-soft tnum sm:w-28 sm:shrink-0">
                {formatPrecise(s.date, 'day')}
              </span>
              <span className="text-sm text-ink">
                <MoneyText>{`${s.label} · ${formatEur(s.amount)}`}</MoneyText>
              </span>
            </span>
            <AddMarkerHere
              label={t('suggestions.add')}
              draft={draftEvent({
                type: 'purchase.other',
                date: s.date,
                note: s.label.slice(0, LIFE_EVENT_NOTE_MAX),
                accountId: s.accountId,
              })}
            />
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The next goal, tax threshold, loan end and retirement, each with how far away it is. */
function Upcoming({ items, today }: { items: TimelineItem[]; today: string }) {
  const { t } = useTranslation('timeline');
  const next = (pick: (i: TimelineItem) => string | null) => {
    const ahead = items.flatMap((item) => {
      const date = pick(item);
      return date !== null && date > today ? [{ item, date }] : [];
    });
    return ahead.sort((a, b) => a.date.localeCompare(b.date))[0];
  };
  const tiles = [
    { kind: 'goal', icon: 'goal', hit: next((i) => (i.category === 'goal' ? i.date : null)) },
    { kind: 'tax', icon: 'tax', hit: next((i) => (i.category === 'tax' ? i.date : null)) },
    { kind: 'credit', icon: 'credit', hit: next((i) => (i.type === 'credit.loan' ? i.end : null)) },
    {
      kind: 'retirement',
      icon: 'work',
      hit: next((i) => (i.type === 'work.retirement' ? i.date : null)),
    },
  ].filter((tile) => tile.hit);
  const aheadCount = items.filter((i) => i.date > today).length;

  return (
    <Card>
      <SectionTitle
        title={t('upcoming.title')}
        aside={t('upcoming.count', { count: aheadCount })}
      />
      {tiles.length === 0 ? (
        <p className="mt-2 text-sm text-ink-soft">{t('upcoming.none')}</p>
      ) : (
        <ul className="mt-3 grid divide-y divide-line sm:grid-cols-2 sm:gap-3 sm:divide-y-0 xl:grid-cols-4">
          {tiles.map(({ kind, icon, hit }) => {
            const Icon = TIMELINE_CATEGORY_ICON[icon]!;
            const { item, date } = hit!;
            const isEnd = kind === 'credit';
            return (
              <li
                key={kind}
                // A phone reads the four as a list; boxed tiles only from where they sit in a row.
                className="min-w-0 max-sm:py-3 max-sm:first:pt-0 max-sm:last:pb-0 sm:rounded-[var(--radius-sm)] sm:border sm:border-line sm:bg-surface-2 sm:p-3.5"
              >
                <p className="flex items-center gap-1.5 text-xs font-medium tracking-wider text-ink-faint uppercase">
                  <Icon width={14} height={14} aria-hidden />
                  {t(`upcoming.${kind}`)}
                </p>
                <p className="mt-1.5 truncate font-display text-base tracking-tight text-ink">
                  {isEnd
                    ? item.name
                    : kind === 'tax'
                      ? typeLabel(t, item.type)
                      : itemLabel(t, item)}
                </p>
                <p className="mt-0.5 text-xs text-ink-soft tnum">
                  {t('upcoming.dateIn', {
                    date: isEnd
                      ? formatPrecise(date, item.endPrecision ?? 'month')
                      : whenText(t, item),
                    delay: delayText(t, monthsFromNow(date)),
                  })}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
