import { useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../lib/api';
import { dateLocale, formatDate } from '../lib/prefs';

/**
 * One line in the shell saying the figures on screen are older than they look.
 *
 * A page that already holds its data keeps it when the API stops answering: throwing
 * away a portfolio because one request failed is the worse of the two mistakes, and
 * every page here does the right thing. What none of them did was say so, and a net
 * worth from twenty minutes ago is indistinguishable from a net worth from now. This
 * is that sentence, once for the whole app rather than on each of the twenty-six
 * pages, and it names the moment the figures were last true.
 *
 * It says nothing when a page has nothing to show: that page draws `LoadError`, which
 * already says what happened and offers the same way out.
 */

/**
 * Whether a failed query means the server stopped answering, rather than refusing
 * this one request. The rule is the query client's own retry rule (see
 * lib/queryClient.ts): a 4xx is an answer about this request, and a 403 on one route
 * is no reason to tell a reader their figures are stale.
 */
function isServerDown(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status >= 500;
}

/**
 * The moment the cache was last filled, or 0 when there is nothing to warn about.
 *
 * The question is not "is any query in error" but "was the last thing we heard from
 * the server a failure": a query that failed and was then left behind by a route
 * change keeps its error state for ever, and asking the first question kept the
 * banner up over an app that had been answering happily for minutes. Comparing the
 * newest failure against the newest success answers the second, and clears itself the
 * moment anything succeeds.
 *
 * A single number rather than an object because `useSyncExternalStore` compares
 * snapshots by identity: a fresh object every call is an endless re-render.
 */
function staleSince(client: QueryClient): number {
  let lastFailure = 0;
  let lastSuccess = 0;
  for (const query of client.getQueryCache().getAll()) {
    const { error, errorUpdatedAt, dataUpdatedAt } = query.state;
    if (error !== null && isServerDown(error) && errorUpdatedAt > lastFailure)
      lastFailure = errorUpdatedAt;
    if (dataUpdatedAt > lastSuccess) lastSuccess = dataUpdatedAt;
  }
  return lastFailure > lastSuccess ? lastSuccess : 0;
}

/** The hour and minute the figures date from, with the day when it is not today. */
function ageLabel(at: number): string {
  const when = new Date(at);
  const time = new Intl.DateTimeFormat(dateLocale(), {
    hour: '2-digit',
    minute: '2-digit',
  }).format(when);
  const today = new Date();
  const sameDay =
    when.getFullYear() === today.getFullYear() &&
    when.getMonth() === today.getMonth() &&
    when.getDate() === today.getDate();
  return sameDay ? time : `${formatDate(when)} ${time}`;
}

export function ServerOutageBanner() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const since = useSyncExternalStore(
    (notify) => client.getQueryCache().subscribe(notify),
    () => staleSince(client),
    () => 0,
  );

  if (!since) return null;

  return (
    <div
      // `status` and not `alert`: this is the state the app is in, not the outcome of
      // something the reader just did, and it must not cut into whatever they are
      // reading. It appears on every page, so interrupting would mean interrupting at
      // every click for as long as the outage lasts.
      role="status"
      className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[var(--radius-sm)] border border-line-strong bg-surface-2 px-4 py-3"
    >
      <p className="text-sm text-ink">
        <span className="font-medium">{t('outage.title')}</span>{' '}
        <span className="text-ink-soft">{t('outage.since', { at: ageLabel(since) })}</span>
      </p>
      <button
        type="button"
        // Refetches what is on screen rather than reloading the page: a reload costs
        // the reader the filters they had typed, and the queries are what failed.
        // `type: 'all'` and not the default `active`: the query that failed is often
        // the one the reader has since navigated away from, and leaving it errored is
        // what used to keep this banner up over an app that was answering again.
        onClick={() => void client.refetchQueries({ type: 'all' })}
        className="shrink-0 rounded-[var(--radius-sm)] border border-line-strong px-3 py-1.5 text-sm text-ink hover:bg-surface pointer-coarse:min-h-11"
      >
        {t('outage.retry')}
      </button>
    </div>
  );
}
