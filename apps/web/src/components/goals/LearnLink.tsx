import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { IconArrowRight } from '../icons';
import { crossRefHref, crossRefLabel, type CrossRef } from '../learn/crossRefs';

/**
 * A link out to the passage that argues what the cushion just said.
 *
 * Shaped like the Learn area's own `CrossRefs` row, but it does not use it: that
 * component reads its wording from the `learn` namespace, which is registered lazily
 * from the Learn chunk and holds the whole course text. Rendering it here would either
 * show raw keys or drag several hundred kilobytes of chapters into the Objectifs
 * bundle. The reference itself is the shared one, declared in `learn/crossRefs.ts` where
 * the integrity check lives, so a retitled section still fails a test rather than
 * silently pointing at its neighbour.
 *
 * The label out of context does not say what it leads to, so the kind is repeated in
 * the accessible name, exactly as the Learn row does it.
 */
export function LearnLink({ reference, className }: { reference: CrossRef; className?: string }) {
  const { t, i18n } = useTranslation('goals');
  const label = crossRefLabel(reference, i18n.language);
  return (
    <Link
      to={crossRefHref(reference, i18n.language)}
      aria-label={t('learnLink.open', { title: label })}
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-line px-2.5 py-1 text-xs font-medium text-ink-soft transition-colors hover:border-line-strong hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-11',
        className,
      )}
    >
      {label}
      <IconArrowRight width={12} height={12} className="text-ink-faint" />
    </Link>
  );
}
