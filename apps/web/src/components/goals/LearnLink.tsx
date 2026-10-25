import { useTranslation } from 'react-i18next';
import { LinkPill } from '../ui';
import { crossRefHref, crossRefLabel, type CrossRef } from '../learn/crossRefs';

/**
 * A link out to the passage that argues what the cushion just said. The house `LinkPill`,
 * not the Learn area's `CrossRefs`: that reads the lazily registered `learn` namespace,
 * which would show raw keys here or drag the course into this bundle. The reference is
 * the shared one in `learn/crossRefs.ts`, whose integrity check catches a retitled
 * section. The kind is repeated in the accessible name, as in the Learn row.
 */
export function LearnLink({ reference, className }: { reference: CrossRef; className?: string }) {
  const { t, i18n } = useTranslation('goals');
  const label = crossRefLabel(reference, i18n.language);
  return (
    <LinkPill
      to={crossRefHref(reference, i18n.language)}
      aria-label={t('learnLink.open', { title: label })}
      className={className}
    >
      {label}
    </LinkPill>
  );
}
