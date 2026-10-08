import { useTranslation } from 'react-i18next';
import { LinkPill } from '../ui';
import { crossRefHref, crossRefLabel, type CrossRef } from '../learn/crossRefs';

/**
 * A link out to the passage that argues what the cushion just said.
 *
 * Drawn by the house `LinkPill`, like the Learn area's own `CrossRefs` row, but it does
 * not use that component: it reads its wording from the `learn` namespace, which is
 * registered lazily from the Learn chunk and holds the whole course text. Rendering it
 * here would either show raw keys or drag several hundred kilobytes of chapters into the
 * Objectifs bundle. What the two share is the pill, which carries no words. The
 * reference itself is the shared one, declared in `learn/crossRefs.ts` where the
 * integrity check lives, so a retitled section still fails a test rather than silently
 * pointing at its neighbour.
 *
 * The label out of context does not say what it leads to, so the kind is repeated in
 * the accessible name, exactly as the Learn row does it.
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
