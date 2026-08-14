import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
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
 * Which of the two sentences fits, and the browser is the only thing asked.
 *
 * The failure itself cannot tell them apart: a dev proxy with nothing behind it
 * answers 502, a machine back from sleep rejects the fetch outright, and both are
 * "the data did not come". `navigator.onLine` is the one signal that means something
 * to the reader, because it names something they can go and fix. Everything else is
 * the server, whatever its status, since nobody can act on the difference between a
 * 500 and a 502.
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
        <Button variant="outline" onClick={onRetry} disabled={retrying} className="mt-1">
          {retrying ? t('loadError.retrying') : t('loadError.retry')}
        </Button>
      )}
    </div>
  );

  return inline ? content : <Card className={clsx('animate-rise', className)}>{content}</Card>;
}
