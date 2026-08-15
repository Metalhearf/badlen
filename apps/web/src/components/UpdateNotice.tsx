import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  APP_VERSION,
  fetchServedVersion,
  readDismissedVersion,
  reloadToLatest,
  rememberDismissedVersion,
} from '../lib/version';

/**
 * One quiet line saying the interface on screen has been replaced on the server.
 *
 * A self-hosted instance is updated by rebuilding the image under whoever is using it.
 * Nothing told them: the tab kept the build it had loaded, talking to an API that had
 * moved on, and the first thing most people saw was the error screen a stale chunk
 * produces. What follows is the maintainer's decision on that, in his words: offer the
 * reload, never force it.
 *
 * Which is a constraint on every detail here, because this can appear while somebody is
 * halfway through typing an operation:
 *
 *  - it takes no focus. `role="status"` is announced by a screen reader in the pause
 *    between the reader's own actions; an alert, or anything focused, would cut into what
 *    they were doing. Nothing here is auto-focused and nothing is a modal.
 *  - it can be waved away, and once waved away for a version it does not come back for
 *    that version, in this tab or in the next one: the dismissal is remembered by
 *    version, not by session. A third version arriving is a different piece of news and
 *    says so.
 *  - it sits below the dialogs (`z-40` against their `z-50`), so a reader in the middle
 *    of the transaction form does not get it over the field they are filling. It is still
 *    there when they close the form.
 *  - it never reappears once the reload has happened, because the reloaded page carries
 *    the version the server is serving and the comparison below is then an equality.
 *
 * Anchored bottom centre rather than in the page flow: a banner above the route would
 * push the form down under the reader's hands, which is a small version of the
 * interruption this is meant to avoid.
 */

/**
 * How often a tab that stays open asks. A self-hosted instance is updated rarely, a
 * handful of times a year, so the cost of asking sooner is real requests against nothing
 * and the cost of asking later is a reader staying on an old build for another half hour.
 * The check also runs when the tab comes back to the foreground, which is what makes the
 * laptop reopened the next morning notice straight away rather than half an hour later.
 */
const CHECK_EVERY_MS = 30 * 60 * 1000;

export function UpdateNotice() {
  const { t } = useTranslation();
  const [served, setServed] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(readDismissedVersion);

  useEffect(() => {
    let live = true;
    const check = () => {
      void fetchServedVersion().then((version) => {
        // null is a check that could not be trusted, not an instance without a version:
        // keeping the last good answer is what stops an outage from clearing a notice
        // that was true.
        if (live && version !== null) setServed(version);
      });
    };

    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  if (served === null || served === APP_VERSION || served === dismissed) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
      <div
        role="status"
        className="animate-rise pointer-events-auto flex w-full max-w-md flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-card border border-line-strong bg-surface px-4 py-3 shadow-[var(--shadow-card)]"
      >
        <p className="min-w-0 text-sm text-ink">
          <span className="font-medium">{t('update.title')}</span>{' '}
          <span className="text-ink-soft">{t('update.body')}</span>
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setDismissed(served);
              rememberDismissedVersion(served);
            }}
            className="rounded-[var(--radius-sm)] px-3 py-1.5 text-sm text-ink-soft hover:text-ink pointer-coarse:min-h-11"
          >
            {t('update.later')}
          </button>
          <button
            type="button"
            onClick={() => void reloadToLatest()}
            className="rounded-[var(--radius-sm)] border border-line-strong px-3 py-1.5 text-sm text-ink hover:bg-surface-2 pointer-coarse:min-h-11"
          >
            {t('update.reload')}
          </button>
        </div>
      </div>
    </div>
  );
}
