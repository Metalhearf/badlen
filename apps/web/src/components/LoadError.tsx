import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Button, Card } from './ui';

/**
 * What a page shows when the data it is made of did not arrive.
 *
 * One of these rather than one per page, because a page left to itself invents a silence:
 * "Chargement…" for ever, or an empty state over a database that is not empty. Three
 * things are owed to the reader and this says all three, what happened, that their data
 * is not gone, and what they can do next. The retry is the page's own `refetch`, so the
 * reader keeps their filters instead of losing them to a full reload.
 */

/** Whether the browser thinks it has a network, now and on every later change. */
function useOnline(): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener('online', cb);
      window.addEventListener('offline', cb);
      return () => {
        window.removeEventListener('online', cb);
        window.removeEventListener('offline', cb);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

/**
 * Which of the two sentences fits, and the browser is the only thing asked. The failure
 * itself cannot tell them apart, and `navigator.onLine` is the one signal that names
 * something the reader can go and fix; nobody can act on the difference between a 500 and
 * a 502.
 */
function cause(online: boolean): 'offline' | 'server' {
  return online ? 'server' : 'offline';
}

/**
 * A failed load, packed so a page can hand it to the card that has to show it.
 * Null when there is nothing to say, which is what makes `{failure && …}` the whole
 * of a child's error handling.
 */
export interface LoadFailure {
  onRetry: () => void;
  retrying: boolean;
}

/** A query that failed before it ever answered; a skeleton in its place would never end. */
export const failureOf = (q: {
  isError: boolean;
  data: unknown;
  isFetching: boolean;
  errorUpdateCount: number;
  refetch: () => unknown;
}): LoadFailure | null =>
  // Asked again, a query that never answered is pending, not failed: the card stays.
  (q.isError || (q.isFetching && q.errorUpdateCount > 0)) && !q.data
    ? { onRetry: () => void q.refetch(), retrying: q.isFetching }
    : null;

export function LoadError({
  onRetry,
  retrying = false,
  /** Drop the card around it, for a block that already sits inside one. */
  inline = false,
  className,
}: {
  onRetry?: () => void;
  retrying?: boolean;
  inline?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const online = useOnline();
  const kind = cause(online);

  const content = (
    <div
      // `alert` and not `status`: this replaces the content the reader came for, so
      // it is read out at once rather than at the next quiet moment.
      role="alert"
      className={clsx(
        'flex flex-col items-center gap-3 text-center',
        inline ? 'py-6' : 'py-10',
        inline && className,
      )}
    >
      <p
        className={clsx(
          'text-ink',
          inline ? 'text-sm font-medium' : 'font-display text-lg tracking-tight',
        )}
      >
        {t('loadError.title')}
      </p>
      <p className="max-w-md text-sm text-ink-soft">{t(`loadError.${kind}`)}</p>
      {onRetry && (
        <Button variant="outline" onClick={onRetry} busy={retrying} className="mt-1">
          {retrying ? t('loadError.retrying') : t('loadError.retry')}
        </Button>
      )}
    </div>
  );

  return inline ? content : <Card className={clsx('animate-rise', className)}>{content}</Card>;
}
