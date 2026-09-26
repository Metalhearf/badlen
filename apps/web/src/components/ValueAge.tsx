import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { ageDays, ageIn } from '../lib/date';
import { formatDate } from '../lib/preferences';

/**
 * How old a value somebody typed is, said plainly beside it.
 *
 * The freshness marks next to it (`PriceFreshness`) speak only when a quote is late, which
 * rests on a cadence the thing should have been refreshed by. A flat, a share of a
 * property fund and a crowdlending account have none, so there is no threshold here, no
 * colour and no badge: a permanent warning on an account that can never satisfy it teaches
 * the reader to stop reading every warning on the page.
 *
 * What is left is the fact, always shown and never judged: a balance typed years ago
 * weighs in today's net worth with the same authority as an ETF refreshed this morning.
 *
 * Deliberately not the same shape as a stale quote either -- that one is a date in
 * brackets, this one an age in words -- so no reader has to work out whether a date beside
 * a flat is an accusation.
 */
export function ValueAgeMark({
  date,
  // The size travels with the caller and is never merged with a default: nothing in this
  // app reconciles two Tailwind text sizes on one element, so a default would win or lose
  // depending on stylesheet order. The phone floor rides inside the default string for the
  // same reason, so a caller that passes its own size replaces both halves.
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
      // `font-sans` because this is a sentence, not a figure. It is drawn beside amounts
      // and inherited their mono from the `tnum` cell it hangs in: at 10 px JetBrains
      // Mono, "il y a 11 jours" is fifteen fixed-pitch characters and measures 90 px,
      // which is exactly the content width of the value column of a category table. It
      // therefore wrapped, and the one row of the demonstration account carrying an age
      // stood at 85 px against 64 for its neighbours -- one row in three, right after the
      // work that had made those heights uniform. In the sans it is 60 px and the row is
      // 64 like the others. Nothing here is a column of digits to be lined up, which is
      // the only thing the mono is for.
      className={clsx('font-sans font-normal text-ink-faint', className)}
      title={t('valueAge.title', { date: formatDate(date), age: token })}
    >
      <span aria-hidden="true">{token}</span>
      {/* The token alone reads as a stray duration next to a figure once it is out
          of the column that gives it its meaning, which is exactly what a screen
          reader gets. The whole sentence goes in instead. */}
      <span className="sr-only">{t('valueAge.title', { date: formatDate(date), age: token })}</span>
    </span>
  );
}
