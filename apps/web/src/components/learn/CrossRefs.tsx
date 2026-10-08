import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { LinkPill } from '../ui';
import { crossRefHref, crossRefLabel, type CrossRef } from './crossRefs';

/**
 * The rendered half of a cross reference: a quiet row of links to the other places in the
 * Learn area that cover the same idea. Built to read like `ToolBridge`, which sits next to
 * it on the cards that carry both, and it renders nothing at all when a passage declares
 * no reference, so most of the section carries no extra chrome.
 *
 * The link text is the passage's own title, which out of context does not say what it
 * leads to, so the kind is repeated in the accessible name: a glossary entry announces
 * itself as a definition, a course section as a chapter passage, and a simulator as a
 * simulator, which is the one that leaves the Learn area altogether.
 */
const OPENS: Record<CrossRef['to'], string> = {
  course: 'crossRef.openSection',
  glossary: 'crossRef.openTerm',
  tool: 'crossRef.openTool',
};

export function CrossRefs({ refs, className }: { refs: CrossRef[]; className?: string }) {
  const { t, i18n } = useTranslation('learn');
  if (!refs.length) return null;

  return (
    <div
      className={clsx(
        'flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-3.5',
        className,
      )}
    >
      <span className="font-mono text-xs tracking-wide text-ink-faint uppercase">
        {t('crossRef.label')}
      </span>
      {refs.map((ref) => {
        const label = crossRefLabel(ref, i18n.language);
        return (
          <LinkPill
            key={`${ref.to}-${label}`}
            to={crossRefHref(ref, i18n.language)}
            aria-label={t(OPENS[ref.to], { title: label })}
          >
            {label}
          </LinkPill>
        );
      })}
    </div>
  );
}
