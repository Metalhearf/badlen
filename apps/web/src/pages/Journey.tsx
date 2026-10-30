import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LIFE_EVENT_NOTE_MAX,
  SUGGESTION_FLOORS,
  accountCategoryOf,
  ymd,
  type SuggestionCursor,
  type TimelineItem,
  type TimelineResponse,
  type TimelineSuggestion,
  type TimelineSuggestionPage,
} from '@badlen/shared';
import { Button, Card, CardSkeleton, SectionTitle } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { RowIconButton } from '../components/RowIconButton';
import { ConfirmDeleteDialog } from '../components/ConfirmDeleteDialog';
import {
  IconArrowUpRight,
  IconEdit,
  IconEye,
  IconEyeOff,
  IconPlus,
  IconTrash,
  TIMELINE_CATEGORY_ICON,
} from '../components/icons';
import { TimelineBand } from '../components/timeline/TimelineBand';
import { Chronology } from '../components/timeline/Chronology';
import { TimelineThread } from '../components/timeline/TimelineThread';
import { EventDialog } from '../components/timeline/EventDialog';
import { AddMarkerHere, draftEvent } from '../components/timeline/AddMarkerHere';
import { formatEur } from '../lib/format';
import { MoneyText } from '../lib/privacy';
import { api, ApiError } from '../lib/api';
import { qk } from '../lib/queryKeys';
import type { AccountRow } from '../lib/accounts';
import { accountPath } from '../lib/wealthScreen';
import { useMediaQuery } from '../lib/useMediaQuery';
import {
  delayText,
  formatPrecise,
  itemLabel,
  monthsFromNow,
  typeLabel,
  useTimeline,
  whenText,
} from '../lib/timeline';

/** Below `sm`, where the band and the chronology become one thread. */
const PHONE = '(max-width: 639.98px)';

/**
 * The dates that shaped the reader's wealth and the ones ahead: tiles, band, chronology,
 * and on a phone the one thread that stands for all three.
 */
export function Journey() {
  const { t } = useTranslation('timeline');
  const qc = useQueryClient();
  const phone = useMediaQuery(PHONE);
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
  // Hidden during this visit: the row stays, muted, so the press is seen and can be undone.
  const [hiddenHere, setHiddenHere] = useState<string[]>([]);
  const [said, setSaid] = useState('');

  const answered = (fresh: TimelineResponse) => {
    setActionError(null);
    qc.setQueryData(qk.timeline(), fresh);
  };
  const reason = (e: unknown) => (e instanceof ApiError ? e.message : t('common:actionError'));
  const refused = (e: unknown) => setActionError(reason(e));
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
  // `item` is the row pressed, so a refusal is told there and not at the top of a long page.
  const hide = useMutation({
    mutationFn: ({ keys }: { keys: string[]; item?: TimelineItem }) =>
      api.patch('/auth/me/preferences', { hiddenTimeline: keys }),
    onSuccess: (_, { keys, item }) => {
      qc.setQueryData<TimelineResponse>(
        qk.timeline(),
        (d) => d && { ...d, items: d.items.map((i) => ({ ...i, hidden: keys.includes(i.key) })) },
      );
      if (!item) return;
      const hidden = keys.includes(item.key);
      if (hidden) setHiddenHere((h) => [...h, item.key]);
      setSaid(t(hidden ? 'list.hiddenSay' : 'list.shownSay', { label: itemLabel(t, item) }));
    },
  });
  const hideError = (key?: string) =>
    hide.isError && hide.variables.item?.key === key ? reason(hide.error) : null;

  if (error) return <LoadError onRetry={() => void refetch()} />;
  const items = data?.items.filter((i) => !i.hidden) ?? [];
  const hiddenKeys = data?.items.filter((i) => i.hidden).map((i) => i.key) ?? [];
  const listed = data?.items.filter((i) => !i.hidden || hiddenHere.includes(i.key)) ?? [];
  // Not `disabled`: that would drop the focus, and a press while one is in flight would
  // write a list that misses it.
  const toggle = (item: TimelineItem) => {
    if (hide.isPending) return;
    hide.mutate({
      keys: item.hidden ? hiddenKeys.filter((k) => k !== item.key) : [...hiddenKeys, item.key],
      item,
    });
  };

  const note = (item: TimelineItem) => {
    const error = hideError(item.key);
    if (error)
      return (
        <span role="alert" className="text-xs text-negative">
          {error}
        </span>
      );
    return item.hidden && <span className="text-xs text-ink-soft">{t('list.hiddenNote')}</span>;
  };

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
      // One button that turns over, so the focus stays on it.
      <RowIconButton
        label={t(item.hidden ? 'list.unhide' : 'list.hide', { label })}
        title={t(item.hidden ? 'list.unhideTitle' : 'list.hideTitle')}
        onClick={() => toggle(item)}
      >
        {item.hidden ? <IconEye width={16} height={16} /> : <IconEyeOff width={16} height={16} />}
      </RowIconButton>
    );
  };

  // Where a derived item is corrected, when this page can link there.
  const sourcePath = (item: TimelineItem) => {
    if (item.source === 'goal') return '/objectifs';
    if (item.source === 'profile') return '/reglages';
    const account = accounts?.find((a) => a.id === item.accountId);
    return item.source !== 'event' && account
      ? accountPath(accountCategoryOf(account), account.id)
      : null;
  };

  // What a row of the thread unfolds onto: the same gestures as `actions`, in words.
  const unfold = (item: TimelineItem) => {
    const label = itemLabel(t, item);
    if (item.source === 'stated')
      return (
        <>
          <Button
            variant="outline"
            size="sm"
            aria-label={t('list.edit', { label })}
            onClick={() => setEditing(item)}
          >
            <IconEdit width={14} height={14} aria-hidden />
            {t('thread.edit')}
          </Button>
          <Button
            variant="danger"
            size="sm"
            aria-label={t('list.delete', { label })}
            onClick={() => setDeleting(item)}
          >
            <IconTrash width={14} height={14} aria-hidden />
            {t('thread.delete')}
          </Button>
        </>
      );
    const to = sourcePath(item);
    return (
      <>
        <Button
          variant="outline"
          size="sm"
          aria-label={t(item.hidden ? 'list.unhide' : 'list.hide', { label })}
          onClick={() => toggle(item)}
        >
          {item.hidden ? (
            <IconEye width={14} height={14} aria-hidden />
          ) : (
            <IconEyeOff width={14} height={14} aria-hidden />
          )}
          {t(item.hidden ? 'list.unhideTitle' : 'thread.hide')}
        </Button>
        {to && (
          <Link
            to={to}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-3 py-2 text-xs font-medium text-ink-soft hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:min-h-9"
          >
            {t(`thread.open.${item.source}`)}
            <IconArrowUpRight width={14} height={14} aria-hidden />
          </Link>
        )}
      </>
    );
  };

  const footer = hiddenKeys.length > 0 && (
    <p className="mt-4 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
      {t('list.hidden', { count: hiddenKeys.length })}
      <Button variant="ghost" size="sm" onClick={() => hide.mutate({ keys: [] })}>
        {t('list.showAll')}
      </Button>
      {hideError() && (
        <span role="alert" className="text-negative">
          {hideError()}
        </span>
      )}
    </p>
  );
  const suggestions = data &&
    (data.suggestions.length > 0 ||
      data.dismissedSuggestions.length > 0 ||
      data.nextSuggestions) && <Suggestions first={data} />;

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
          {phone ? (
            <>
              <TimelineThread
                items={listed}
                birthDate={data.birthDate}
                today={today}
                unfold={unfold}
                note={note}
                footer={footer}
              />
              {suggestions}
            </>
          ) : (
            <>
              <Upcoming items={items} today={today} />
              <TimelineBand items={items} birthDate={data.birthDate} today={today} />
              {suggestions}
              <Chronology
                items={listed}
                today={today}
                actions={actions}
                note={note}
                footer={footer}
              />
            </>
          )}
          <p role="status" className="sr-only">
            {said}
          </p>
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

/**
 * Large one-off expenses, each one click from the form with its date and label filled in, or
 * from being set aside for good, which the API answers with the next one.
 */
function Suggestions({ first }: { first: TimelineSuggestionPage }) {
  const { t } = useTranslation('timeline');
  const qc = useQueryClient();
  // Null on the first page, which the timeline itself carries.
  const [cursor, setCursor] = useState<SuggestionCursor | null>(null);
  const page = useQuery({
    queryKey: qk.timelineSuggestions(cursor),
    queryFn: () =>
      api.get<TimelineSuggestionPage>(
        `/timeline/suggestions?skip=${cursor!.skip}&floor=${cursor!.floor}`,
      ),
    enabled: cursor !== null,
    placeholderData: keepPreviousData,
  });
  const shown = (cursor && page.data) || first;
  const { suggestions, dismissedSuggestions: dismissed, nextSuggestions: next } = shown;
  const floor = cursor?.floor ?? SUGGESTION_FLOORS[0];
  const list = useRef<HTMLUListElement>(null);
  // Set when the reader asks for more, so a refetch after a dismissal leaves the focus be.
  const arriving = useRef(false);
  // Set aside during this visit: kept on screen, muted, for the miss-click to be undone.
  const [setAside, setSetAside] = useState<TimelineSuggestion[]>([]);
  const [said, setSaid] = useState('');
  const dismiss = useMutation({
    mutationFn: ({ ids }: { ids: string[]; row?: TimelineSuggestion }) =>
      api.patch('/auth/me/preferences', { dismissedSuggestions: ids }),
    onSuccess: (_, { ids, row }) => {
      qc.setQueriesData<TimelineSuggestionPage>(
        { queryKey: qk.timeline() },
        (d) => d && { ...d, dismissedSuggestions: ids },
      );
      void qc.invalidateQueries({ queryKey: qk.timeline() });
      if (!row) return;
      const out = ids.includes(row.transactionId);
      if (out) setSetAside((a) => [...a, row]);
      setSaid(
        t(out ? 'suggestions.dismissedSay' : 'suggestions.restoredSay', { label: row.label }),
      );
    },
  });
  const failure = (id?: string) =>
    dismiss.isError && dismiss.variables.row?.transactionId === id
      ? dismiss.error instanceof ApiError
        ? dismiss.error.message
        : t('common:actionError')
      : null;
  const toggle = (s: TimelineSuggestion) => {
    if (dismiss.isPending) return;
    const out = dismissed.includes(s.transactionId);
    dismiss.mutate({
      ids: out ? dismissed.filter((id) => id !== s.transactionId) : [...dismissed, s.transactionId],
      row: s,
    });
  };
  const more = (to: SuggestionCursor) => {
    arriving.current = true;
    setSetAside([]);
    setCursor(to);
  };
  useEffect(() => {
    if (!arriving.current || !page.data || page.isPlaceholderData) return;
    arriving.current = false;
    list.current?.focus();
    setSaid(t('suggestions.moreSay', { count: page.data.suggestions.length }));
  }, [page.data, page.isPlaceholderData, t]);
  const pageError =
    page.error && (page.error instanceof ApiError ? page.error.message : t('common:actionError'));

  // The API orders by amount, largest first; a row set aside keeps its place among them.
  const rows = [
    ...suggestions,
    ...setAside.filter((a) => !suggestions.some((s) => s.transactionId === a.transactionId)),
  ].sort((a, b) => Number(a.amount) - Number(b.amount));

  return (
    <Card>
      <SectionTitle title={t('suggestions.title')} />
      <p className="mt-1 text-sm text-ink-soft">{t('suggestions.help')}</p>
      <ul ref={list} tabIndex={-1} className="mt-3 divide-y divide-line">
        {rows.map((s) => {
          const out = dismissed.includes(s.transactionId);
          const error = failure(s.transactionId);
          return (
            <li key={s.transactionId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="flex min-w-0 flex-1 flex-col max-sm:basis-full sm:flex-row sm:items-center sm:gap-3">
                <span className="text-xs text-ink-soft tnum sm:w-28 sm:shrink-0">
                  {formatPrecise(s.date, 'day')}
                </span>
                <span className="flex flex-col">
                  <span className={`text-sm ${out ? 'text-ink-faint' : 'text-ink'}`}>
                    <MoneyText>{`${s.label} · ${formatEur(s.amount)}`}</MoneyText>
                  </span>
                  {error ? (
                    <span role="alert" className="text-xs text-negative">
                      {error}
                    </span>
                  ) : (
                    out && (
                      <span className="text-xs text-ink-soft">
                        {t('suggestions.dismissedNote')}
                      </span>
                    )
                  )}
                </span>
              </span>
              {/* Under the text on a phone, the first word aligned with it. */}
              <span className="flex shrink-0 gap-1 max-sm:-ml-3">
                {/* One button that turns over, so the focus stays on it. */}
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t(out ? 'suggestions.restoreLabel' : 'suggestions.dismissLabel', {
                    label: s.label,
                  })}
                  title={out ? undefined : t('suggestions.dismissTitle')}
                  busy={dismiss.isPending && dismiss.variables.row === s}
                  onClick={() => toggle(s)}
                >
                  {t(out ? 'suggestions.restore' : 'suggestions.dismiss')}
                </Button>
                <AddMarkerHere
                  label={t('suggestions.add')}
                  draft={draftEvent({
                    type: 'purchase.other',
                    date: s.date,
                    note: s.label.slice(0, LIFE_EVENT_NOTE_MAX),
                    accountId: s.accountId,
                  })}
                />
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
        {next ? (
          <>
            {next.floor < floor &&
              // "No more" only once some have been shown above that amount.
              t(rows.length ? 'suggestions.noneAbove' : 'suggestions.noneAboveAtAll', {
                amount: formatEur(floor, { decimals: 0 }),
              })}
            <Button
              variant="ghost"
              size="sm"
              busy={page.isPlaceholderData || page.isLoading}
              onClick={() => more(next)}
            >
              {next.floor < floor
                ? t('suggestions.lower', { amount: formatEur(next.floor, { decimals: 0 }) })
                : t('suggestions.more')}
            </Button>
          </>
        ) : (
          t('suggestions.noMore')
        )}
        {pageError && (
          <span role="alert" className="text-negative">
            {pageError}
          </span>
        )}
      </p>
      {dismissed.length > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
          {t('suggestions.dismissed', { count: dismissed.length })}
          <Button variant="ghost" size="sm" onClick={() => dismiss.mutate({ ids: [] })}>
            {t('suggestions.restoreAll')}
          </Button>
          {failure() && (
            <span role="alert" className="text-negative">
              {failure()}
            </span>
          )}
        </p>
      )}
      <p role="status" className="sr-only">
        {said}
      </p>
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
