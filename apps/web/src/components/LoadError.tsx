import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { ApiError } from '../lib/api';
import { Button, Card } from './ui';

/**
 * What a page shows when the data it is made of did not arrive.
 *
 * There is one of these rather than one per page, because the eight pages that
 * needed it invented eight different silences: five sat on "Chargement…" for ever,
 * three printed their empty state — "Aucune opération pour l'instant" over a
 * database holding four hundred — and one drew nothing at all. None of them said a
 * request had failed, and none offered a way to ask again.
 *
 * Three things are owed to the reader here and this says all three: what happened,
 * that their data is not gone, and what they can do next. The retry is the page's
 * own `refetch`, so the reader stays where they are instead of losing their filters
 * to a full reload.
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
 * Which of the two sentences fits. A failure with no HTTP status behind it never
 * reached a server, so it is the network that is missing and not the server that
 * refused; `navigator.onLine` confirms it when the browser knows. Everything else
 * is the server, whatever its status, because a reader can do nothing with the
 * difference between a 500 and a 502.
 */
function cause(error: unknown, online: boolean): 'offline' | 'server' {
  if (!online) return 'offline';
  return error instanceof ApiError ? 'server' : 'offline';
}

/**
 * A failed load, packed so a page can hand it to the card that has to show it.
 * Null when there is nothing to say, which is what makes `{failure && …}` the whole
 * of a child's error handling.
 */
export interface LoadFailure {
  error: unknown;
  onRetry: () => void;
  retrying: boolean;
}

export function LoadError({
  error,
  onRetry,
  retrying = false,
  /** Drop the card around it, for a block that already sits inside one. */
  inline = false,
  className,
}: {
  error?: unknown;
  onRetry?: () => void;
  retrying?: boolean;
  inline?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const online = useOnline();
  const kind = cause(error, online);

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
      <p className={clsx('text-ink', inline ? 'text-sm font-medium' : 'font-display text-lg')}>
        {t('loadError.title')}
      </p>
      <p className="max-w-md text-sm text-ink-soft">{t(`loadError.${kind}`)}</p>
      {onRetry && (
        <Button variant="outline" onClick={onRetry} disabled={retrying} className="mt-1">
          {retrying ? t('loadError.retrying') : t('loadError.retry')}
        </Button>
      )}
    </div>
  );

  return inline ? content : <Card className={clsx('animate-rise', className)}>{content}</Card>;
}
