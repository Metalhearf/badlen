import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { TIMELINE_CATEGORIES, type TimelineCategory } from '@badlen/shared';
import { TIMELINE_CATEGORY_ICON } from '../icons';

/**
 * One box per category the reader has something in: the filter the frise and every chart's
 * markers share, so ticking one here ticks it there.
 */
export function CategoryChecks({
  counts,
  shown,
  setShown,
}: {
  counts: Map<TimelineCategory, number>;
  shown: TimelineCategory[];
  setShown: (next: TimelineCategory[]) => void;
}) {
  const { t } = useTranslation('timeline');
  return (
    <div role="group" aria-label={t('frise.filter')} className="flex flex-wrap gap-2">
      {TIMELINE_CATEGORIES.filter((c) => counts.has(c)).map((c) => {
        const Icon = TIMELINE_CATEGORY_ICON[c]!;
        const on = shown.includes(c);
        return (
          <label
            key={c}
            className={clsx(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand pointer-coarse:min-h-11',
              on ? 'text-ink' : 'text-ink-faint',
            )}
          >
            <input
              type="checkbox"
              className="accent-[var(--brand)]"
              checked={on}
              onChange={() => setShown(on ? shown.filter((x) => x !== c) : [...shown, c])}
            />
            <Icon width={14} height={14} aria-hidden />
            {t(`category.${c}`)}
            <span className="tnum text-ink-faint">{counts.get(c)}</span>
          </label>
        );
      })}
    </div>
  );
}
