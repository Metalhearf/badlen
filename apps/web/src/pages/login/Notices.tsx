import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** The box both notices are drawn in, above the form and outside its error slot. */
function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="status" className="mb-6 rounded-[var(--radius-sm)] border bg-surface-2 px-4 py-3">
      <p className="text-sm font-medium text-ink">{title}</p>
      {children}
    </div>
  );
}

/**
 * Why the reader is looking at this screen, when they did not ask to be: a sign-in form
 * is a bewildering thing to be handed with no reason given. Above the form rather than in
 * its error slot, being the state this page was entered in and not something the reader
 * just did wrong.
 */
export function SessionExpiredNotice() {
  const { t } = useTranslation('auth');
  return (
    <Notice title={t('sessionExpired.title')}>
      <p className="mt-1 text-sm text-ink-soft">{t('sessionExpired.message')}</p>
    </Notice>
  );
}

/**
 * The query that failed is the one deciding whether sign-up and the demo are offered, so
 * swallowing it leaves a screen quietly missing two of its three ways in. Signing in stays
 * offered: credentials that work are still worth a try, which this screen has no way of
 * ruling out.
 */
export function ConfigUnreachableNotice({
  retrying,
  onRetry,
}: {
  retrying: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation('auth');
  return (
    <Notice title={t('configFailed.title')}>
      <p className="mt-1 text-sm text-ink-soft">{t('configFailed.message')}</p>
      <button
        type="button"
        onClick={retrying ? undefined : onRetry}
        aria-disabled={retrying || undefined}
        className="mt-2 text-sm text-brand hover:underline aria-disabled:opacity-60 pointer-coarse:min-h-9"
      >
        {t('configFailed.retry')}
      </button>
    </Notice>
  );
}
