import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { ageDays, ageIn } from '../lib/date';
import { formatDate } from '../lib/prefs';

/**
 * How old a value somebody typed is, said plainly beside it.
 *
 * The freshness marks next to it (`PriceFreshness`) speak about quotes, and speak
 * only when a quote is late: a share priced last Friday is normal and gets nothing,
 * a coin priced last month is a fault and gets its date. That whole idea rests on a
 * cadence — the thing should have been refreshed by now — and a flat, a share of a
 * property fund or a crowdlending account has none. Nobody publishes what a flat is
 * worth on Tuesday. So there is no threshold here, no colour and no badge: an old
 * stated value is not a fault to be repaired, and a permanent warning on an account
 * that can never satisfy it is the surest way to teach the reader to stop reading
 * every warning on the page, including the ones that mean something.
 *
 * What is left is the fact, always shown and never judged: a balance typed in 2021
 * weighs in today's net worth with the same authority as an ETF refreshed this
 * morning, and the only thing the reader needs is to be able to see which of the
 * two they are looking at.
 *
 * Deliberately not the same shape as a stale quote either. That one is a date in
 * brackets; this one is an age in words. Same quiet ink and same small size, so
 * they read as one family, and no reader has to work out whether "(12 mars 2021)"
 * beside a flat is an accusation.
 */
export function ValueAgeMark({
  date,
  // The size travels with the caller and is never merged with a default here:
  // nothing in this app reconciles two Tailwind text sizes on one element, so a
  // default would quietly win or lose depending on the stylesheet order. A table
  // row wants the smallest ink there is; a property card sits under a 2xl figure
  // and would lose it.
  //
  // The phone floor rides in the default rather than beside it, for that same
  // reason: it is one string, so a caller that passes its own size replaces both
  // halves and no two sizes ever meet on this element. Callers that pass `text-xs`
  // are already at the floor and lose nothing. The default is what "aujourd'hui"
  // was rendered at on a phone, 10px, in every money table that shows an age.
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
