import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { ageDays, ageIn } from '../lib/date';
import { formatDate } from '../lib/preferences';

/**
 * How old a value somebody typed is, said plainly beside it. A flat or a crowdlending
 * account has no refresh cadence, so no threshold, colour or badge (`PriceFreshness`
 * speaks only when a quote is late): a permanent warning teaches the reader to ignore all
 * of them. An age in words, not a date in brackets like a stale quote.
 */
export function ValueAgeMark({
  date,
  // Never merged with a default: two Tailwind text sizes on one element resolve by
  // stylesheet order. The phone floor rides in the default, so a caller replaces both.
  className = 'text-[10px] max-md:text-xs',
}: {
  date: string | null;
  className?: string;
}) {
  const { t } = useTranslation('wealth');
  if (!date) return null;
  const { unit, count } = ageIn(ageDays(date));
  const token = t(`valueAge.${unit}`, { count });
  return (
    <span
      // `font-sans`: a sentence, not a figure. In the inherited mono, "il y a 11 jours" is
      // 90 px, the value column's whole width, and wrapped its row to 85 px against 64.
      className={clsx('font-sans font-normal text-ink-faint', className)}
      title={t('valueAge.title', { date: formatDate(date), age: token })}
    >
      <span aria-hidden="true">{token}</span>
      {/* The token alone reads as a stray duration to a screen reader; the whole sentence. */}
      <span className="sr-only">{t('valueAge.title', { date: formatDate(date), age: token })}</span>
    </span>
  );
}
