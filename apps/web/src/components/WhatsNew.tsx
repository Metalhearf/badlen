import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { closeWhatsNew, useWhatsNew, useWhatsNewDialog } from '../lib/whatsNew';
import { formatDate } from '../lib/preferences';
import { DialogShell } from './ui';
import { RailTip } from './HoverCard';
import { IconClose, IconSparkles } from './icons';

const RELEASES_URL = 'https://github.com/Metalhearf/badlen/releases';

/**
 * What the foot of the menu shows while the newest entry is unseen: a card in the
 * expanded sidebar and the drawer, an icon with a dot in the 72 px rail. Nothing at all
 * once it has been opened or turned away; Settings, About keeps the way in.
 */
export function WhatsNewEntry({
  collapsed = false,
  onOpen,
}: {
  collapsed?: boolean;
  /** The drawer shuts itself, or the dialog would stand over it. */
  onOpen?: () => void;
}) {
  const { t } = useTranslation();
  const { latest, unseen, dismiss, open: openDialog } = useWhatsNew();
  const open = () => {
    onOpen?.();
    openDialog();
  };
  if (!latest || !unseen) return null;

  if (collapsed) {
    const label = t('whatsNew.railLabel', { version: latest.version });
    return (
      <div className="mt-2 shrink-0">
        <RailTip label={label}>
          <button
            type="button"
            onClick={open}
            aria-label={label}
            className="relative flex w-full items-center justify-center rounded-[var(--radius-sm)] py-2 text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9"
          >
            <IconSparkles />
            <span
              aria-hidden
              className="absolute right-4 top-1.5 h-2 w-2 rounded-full bg-brand ring-2 ring-[var(--surface)]"
            />
          </button>
        </RailTip>
      </div>
    );
  }

  return (
    <section
      aria-label={t('whatsNew.title')}
      className="group/whats relative mt-4 shrink-0 rounded-card border border-line bg-surface-2 p-3"
    >
      <div className="flex items-center gap-2 pr-6">
        <IconSparkles aria-hidden className="shrink-0 text-brand" width={16} height={16} />
        <div className="flex min-w-0 flex-col">
          <span className="text-sm font-medium leading-tight">{t('whatsNew.title')}</span>
          <span className="tnum text-xs text-ink-faint">
            {t('whatsNew.version', { version: latest.version })}
          </span>
        </div>
      </div>
      <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-ink-soft">{latest.summary}</p>
      <button
        type="button"
        onClick={open}
        className="mt-2 inline-flex items-center text-xs font-medium text-brand hover:underline pointer-coarse:min-h-9"
      >
        {t('whatsNew.open')}
      </button>
      {/* Shown on hover, on keyboard focus and where there is no hover: a close button that
          took the tap while invisible would be a trap. */}
      <button
        type="button"
        onClick={dismiss}
        aria-label={t('whatsNew.dismiss')}
        className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-[var(--radius-sm)] text-ink-faint opacity-0 transition-opacity hover:text-ink focus-visible:opacity-100 group-hover/whats:opacity-100 pointer-coarse:h-9 pointer-coarse:w-9 pointer-coarse:opacity-100"
      >
        <IconClose width={14} height={14} />
      </button>
    </section>
  );
}

/** The dialog every entry opens, mounted once in the shell. */
export function WhatsNewDialog() {
  const open = useWhatsNewDialog();
  return open ? <WhatsNewDialogBody /> : null;
}

function WhatsNewDialogBody() {
  const { t } = useTranslation();
  const { releases } = useWhatsNew();
  const titleId = useId();
  return (
    <DialogShell onClose={closeWhatsNew} aria-labelledby={titleId}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="flex items-center gap-2 font-display text-lg tracking-tight">
            <IconSparkles aria-hidden className="text-brand" />
            {t('whatsNew.dialogTitle')}
          </h2>
          <button
            type="button"
            data-dismiss
            onClick={closeWhatsNew}
            aria-label={t('whatsNew.close')}
            className="-mr-2 -mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-[var(--radius-sm)] text-ink-soft hover:bg-surface-2 hover:text-ink"
          >
            <IconClose width={18} height={18} />
          </button>
        </div>
        <ol className="mt-4 flex flex-col gap-6">
          {releases.map((release, i) => (
            <li key={release.version} className={clsx(i > 0 && 'border-t border-line pt-6')}>
              <h3 className="flex flex-wrap items-baseline gap-x-3 text-sm font-semibold">
                <span className="tnum">{t('whatsNew.version', { version: release.version })}</span>
                <span className="tnum text-xs font-normal text-ink-faint">
                  {t('whatsNew.releasedOn', { date: formatDate(release.date) })}
                </span>
              </h3>
              <p className="mt-1 text-sm text-ink-soft">{release.summary}</p>
              <ul className="mt-3 flex list-disc flex-col gap-2 pl-5 text-sm marker:text-ink-faint">
                {release.highlights.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        <a
          href={RELEASES_URL}
          target="_blank"
          rel="noreferrer"
          className="mt-6 inline-flex items-center text-sm font-medium text-brand hover:underline pointer-coarse:min-h-9"
        >
          {t('whatsNew.allReleases')}
        </a>
      </div>
    </DialogShell>
  );
}
